-- Finance (Track 07, phase 5): invoices, payments with their allocations, expenses and monthly retainers.
-- New tables, and one empty column on "project_milestones". Every amount is whole Rupiah.

-- Give up after three seconds when someone is writing to a referenced table: the whole file rolls back
-- and can be run again.
SET LOCAL lock_timeout = '3s';

CREATE TABLE "retainers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE RESTRICT,
  "project_id" uuid REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  "lead_id" uuid REFERENCES "leads"("id") ON DELETE RESTRICT,
  "proposal_version_id" uuid REFERENCES "proposal_versions"("id") ON DELETE RESTRICT,
  "name" text NOT NULL,
  "model" text CONSTRAINT "retainers_model_check" CHECK ("model" IN ('seed', 'grow', 'scale')),
  "lines_json" jsonb NOT NULL,
  "issue_day" integer NOT NULL CONSTRAINT "retainers_issue_day_check" CHECK ("issue_day" BETWEEN 1 AND 31),
  "due_in_days" integer NOT NULL DEFAULT 14
    CONSTRAINT "retainers_due_in_days_check" CHECK ("due_in_days" BETWEEN 0 AND 365),
  "starts_on" date,
  "ends_on" date,
  -- The month that is billed next. Only an active one has to have it.
  "next_period" text
    CONSTRAINT "retainers_next_period_check" CHECK ("next_period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  "status" text NOT NULL DEFAULT 'menunggu'
    CONSTRAINT "retainers_status_check" CHECK ("status" IN ('menunggu', 'aktif', 'jeda', 'selesai')),
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "retainers_active_check" CHECK ("status" <> 'aktif' OR "next_period" IS NOT NULL),
  CONSTRAINT "retainers_ends_check" CHECK ("ends_on" >= "starts_on")
);

-- One approval makes one retainer, whatever happens twice.
CREATE UNIQUE INDEX "retainers_proposal_version_uidx" ON "retainers" ("proposal_version_id");
CREATE INDEX "retainers_client_idx" ON "retainers" ("client_id");
CREATE INDEX "retainers_status_next_period_idx" ON "retainers" ("status", "next_period");

CREATE TABLE "invoices" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "number" text,
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE RESTRICT,
  "project_id" uuid REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  "lead_id" uuid REFERENCES "leads"("id") ON DELETE RESTRICT,
  "retainer_id" uuid REFERENCES "retainers"("id") ON DELETE RESTRICT,
  "retainer_period" text
    CONSTRAINT "invoices_retainer_period_check" CHECK ("retainer_period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  -- The milestone it was made for. It stays after a cancellation, when "project_milestones"."invoice_id"
  -- is free again. No foreign key: a milestone that was added by hand can be removed after that.
  "source_milestone_id" uuid,
  "kind" text NOT NULL DEFAULT 'lainnya'
    CONSTRAINT "invoices_kind_check" CHECK ("kind" IN ('dp', 'termin', 'pelunasan', 'retainer', 'lainnya')),
  "model" text CONSTRAINT "invoices_model_check" CHECK ("model" IN ('seed', 'grow', 'scale')),
  "locale" text NOT NULL CONSTRAINT "invoices_locale_check" CHECK ("locale" IN ('id', 'en')),
  "status" text NOT NULL DEFAULT 'draft'
    CONSTRAINT "invoices_status_check" CHECK ("status" IN ('draft', 'terbit', 'batal')),
  "issue_on" date,
  "due_on" date,
  "billing_snapshot" jsonb,
  "service_total" bigint NOT NULL CONSTRAINT "invoices_service_total_check" CHECK ("service_total" >= 0),
  "passthrough_total" bigint NOT NULL
    CONSTRAINT "invoices_passthrough_total_check" CHECK ("passthrough_total" >= 0),
  "total" bigint NOT NULL,
  "notes" text,
  "issued_at" timestamptz,
  "void_reason" text,
  "written_off_amount" bigint NOT NULL DEFAULT 0,
  "written_off_on" date,
  "write_off_reason" text,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "invoices_total_check" CHECK ("total" = "service_total" + "passthrough_total"),
  CONSTRAINT "invoices_retainer_check" CHECK (("retainer_id" IS NULL) = ("retainer_period" IS NULL)),
  CONSTRAINT "invoices_due_check" CHECK ("due_on" >= "issue_on"),
  -- The number is given when it is issued, never before, and a cancelled one keeps it.
  CONSTRAINT "invoices_number_check" CHECK (("number" IS NULL) = ("issued_at" IS NULL)),
  CONSTRAINT "invoices_draft_check" CHECK ("status" <> 'draft' OR "number" IS NULL),
  CONSTRAINT "invoices_issued_check" CHECK (
    "status" <> 'terbit' OR (
      "number" IS NOT NULL AND "issue_on" IS NOT NULL AND "due_on" IS NOT NULL
      AND "billing_snapshot" IS NOT NULL AND "total" > 0
    )
  ),
  CONSTRAINT "invoices_void_check" CHECK (("status" = 'batal') = ("void_reason" IS NOT NULL)),
  CONSTRAINT "invoices_written_off_amount_check" CHECK ("written_off_amount" BETWEEN 0 AND "total"),
  CONSTRAINT "invoices_write_off_check" CHECK (
    "written_off_amount" = 0 OR ("written_off_on" IS NOT NULL AND "write_off_reason" IS NOT NULL)
  )
);

CREATE UNIQUE INDEX "invoices_number_uidx" ON "invoices" ("number");
-- A month, and a milestone, is billed by one invoice at a time.
CREATE UNIQUE INDEX "invoices_retainer_period_uidx" ON "invoices" ("retainer_id", "retainer_period")
  WHERE "status" <> 'batal';
CREATE UNIQUE INDEX "invoices_source_milestone_uidx" ON "invoices" ("source_milestone_id")
  WHERE "status" <> 'batal';
CREATE INDEX "invoices_status_due_idx" ON "invoices" ("status", "due_on");
CREATE INDEX "invoices_client_idx" ON "invoices" ("client_id");
CREATE INDEX "invoices_project_idx" ON "invoices" ("project_id");

CREATE TABLE "invoice_lines" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "invoice_id" uuid NOT NULL REFERENCES "invoices"("id") ON DELETE RESTRICT,
  "sort" integer NOT NULL,
  "kind" text NOT NULL CONSTRAINT "invoice_lines_kind_check" CHECK ("kind" IN ('jasa', 'titipan')),
  "unit" text CONSTRAINT "invoice_lines_unit_check" CHECK (
    "unit" IN ('strategy', 'creative', 'web-development', 'growth', 'social', 'data-analytics')
  ),
  "description" text NOT NULL,
  "quantity" integer NOT NULL CONSTRAINT "invoice_lines_quantity_check" CHECK ("quantity" >= 1),
  "unit_price" bigint NOT NULL CONSTRAINT "invoice_lines_unit_price_check" CHECK ("unit_price" >= 0),
  "discount" bigint NOT NULL DEFAULT 0 CONSTRAINT "invoice_lines_discount_check" CHECK ("discount" >= 0),
  "amount" bigint NOT NULL CONSTRAINT "invoice_lines_amount_check" CHECK ("amount" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "invoice_lines_product_check" CHECK ("amount" = "quantity" * "unit_price" - "discount"),
  CONSTRAINT "invoice_lines_service_unit_check" CHECK ("kind" = 'titipan' OR "unit" IS NOT NULL)
);

CREATE INDEX "invoice_lines_invoice_sort_idx" ON "invoice_lines" ("invoice_id", "sort");

CREATE TABLE "payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "invoice_id" uuid NOT NULL REFERENCES "invoices"("id") ON DELETE RESTRICT,
  "received_on" date NOT NULL,
  "cash_amount" bigint NOT NULL CONSTRAINT "payments_cash_amount_check" CHECK ("cash_amount" >= 0),
  -- Tax that the client kept back. It settles the invoice, but it is no income.
  "withheld_amount" bigint NOT NULL DEFAULT 0
    CONSTRAINT "payments_withheld_amount_check" CHECK ("withheld_amount" >= 0),
  "method" text NOT NULL CONSTRAINT "payments_method_check" CHECK ("method" IN ('transfer', 'tunai', 'lainnya')),
  "reference" text,
  "proof_file_id" uuid REFERENCES "stored_files"("id") ON DELETE RESTRICT,
  "status" text NOT NULL DEFAULT 'sah' CONSTRAINT "payments_status_check" CHECK ("status" IN ('sah', 'batal')),
  "void_reason" text,
  "voided_at" timestamptz,
  "created_by" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "payments_amount_check" CHECK ("cash_amount" + "withheld_amount" > 0),
  CONSTRAINT "payments_void_check" CHECK (
    ("status" = 'batal') = ("void_reason" IS NOT NULL) AND ("status" = 'batal') = ("voided_at" IS NOT NULL)
  )
);

CREATE INDEX "payments_received_on_idx" ON "payments" ("received_on");
CREATE INDEX "payments_invoice_idx" ON "payments" ("invoice_id");

-- How a payment was split over the lines, worked out once and stored.
CREATE TABLE "payment_allocations" (
  "payment_id" uuid NOT NULL REFERENCES "payments"("id") ON DELETE RESTRICT,
  "invoice_line_id" uuid NOT NULL REFERENCES "invoice_lines"("id") ON DELETE RESTRICT,
  "cash_amount" bigint NOT NULL CONSTRAINT "payment_allocations_cash_amount_check" CHECK ("cash_amount" >= 0),
  "withheld_amount" bigint NOT NULL DEFAULT 0
    CONSTRAINT "payment_allocations_withheld_amount_check" CHECK ("withheld_amount" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("payment_id", "invoice_line_id")
);

CREATE INDEX "payment_allocations_line_idx" ON "payment_allocations" ("invoice_line_id");

CREATE TABLE "expense_categories" (
  "key" text PRIMARY KEY,
  "label" text NOT NULL,
  "sort" integer NOT NULL,
  "active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

INSERT INTO "expense_categories" ("key", "label", "sort") VALUES
  ('freelancer', 'Freelancer', 0),
  ('kol', 'KOL', 1),
  ('operasional', 'Operasional', 2),
  ('tools', 'Tools', 3),
  ('iklan', 'Iklan & promosi', 4),
  ('transport', 'Transport', 5),
  ('pajak-admin', 'Pajak & administrasi', 6),
  ('pengembalian', 'Pengembalian dana klien', 7),
  ('lainnya', 'Lainnya', 8);

CREATE TABLE "expenses" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "spent_on" date NOT NULL,
  "category_key" text NOT NULL REFERENCES "expense_categories"("key") ON DELETE RESTRICT,
  "description" text NOT NULL,
  "amount" bigint NOT NULL CONSTRAINT "expenses_amount_check" CHECK ("amount" > 0),
  "fund" text NOT NULL CONSTRAINT "expenses_fund_check" CHECK ("fund" IN ('bisnis', 'titipan')),
  "client_id" uuid REFERENCES "clients"("id") ON DELETE RESTRICT,
  "project_id" uuid REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  "team_member_id" uuid REFERENCES "team_members"("id") ON DELETE RESTRICT,
  "vendor" text,
  "proof_file_id" uuid REFERENCES "stored_files"("id") ON DELETE RESTRICT,
  "proof_url" text,
  "status" text NOT NULL DEFAULT 'sah' CONSTRAINT "expenses_status_check" CHECK ("status" IN ('sah', 'batal')),
  "void_reason" text,
  -- The cancelled expense that this one corrects.
  "replaces_id" uuid REFERENCES "expenses"("id") ON DELETE RESTRICT,
  "created_by" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "expenses_fund_client_check" CHECK ("fund" = 'bisnis' OR "client_id" IS NOT NULL),
  CONSTRAINT "expenses_void_check" CHECK (("status" = 'batal') = ("void_reason" IS NOT NULL))
);

CREATE INDEX "expenses_spent_on_idx" ON "expenses" ("spent_on");
CREATE INDEX "expenses_client_idx" ON "expenses" ("client_id");
CREATE INDEX "expenses_project_idx" ON "expenses" ("project_id");
CREATE UNIQUE INDEX "expenses_replaces_uidx" ON "expenses" ("replaces_id");

-- The invoice, draft or issued, that bills this milestone now. Empty again once that one is cancelled.
ALTER TABLE "project_milestones"
  ADD COLUMN "invoice_id" uuid REFERENCES "invoices"("id") ON DELETE RESTRICT;
CREATE INDEX "project_milestones_invoice_idx" ON "project_milestones" ("invoice_id");

-- No policies: the application connects as the table owner, every other role gets nothing.
ALTER TABLE "retainers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoice_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_allocations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "expense_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "expenses" ENABLE ROW LEVEL SECURITY;
