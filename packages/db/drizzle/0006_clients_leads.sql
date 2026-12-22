-- Clients and leads (Track 07, phase 2): clients, their contacts, leads with activities, who holds
-- access to what, and renewals. New tables and one index: the deployed code does not notice them.

-- A foreign key to users waits for the writes on that table, and every later write waits behind it.
-- The same holds for an index. Give up after three seconds instead: the whole file rolls back and can
-- be run again.
SET LOCAL lock_timeout = '3s';

-- Anonymizing a client looks up the operations that wrote its records.
CREATE INDEX "business_operations_entity_idx" ON "business_operations" ("entity_id");

CREATE TABLE "clients" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" text NOT NULL,
  "kind" text NOT NULL
    CONSTRAINT "clients_kind_check" CHECK ("kind" IN ('perusahaan', 'perorangan')),
  "stage" text NOT NULL DEFAULT 'prospek'
    CONSTRAINT "clients_stage_check" CHECK ("stage" IN ('prospek', 'klien', 'arsip')),
  -- Someone set the stage to klien directly, so no lead that is opened again takes it away.
  "entered_as_client" boolean NOT NULL DEFAULT false,
  "locale" text NOT NULL DEFAULT 'id'
    CONSTRAINT "clients_locale_check" CHECK ("locale" IN ('id', 'en')),
  "industry" text,
  "website" text,
  "billing_name" text,
  "billing_address" text,
  "tax_id" text,
  "first_source" text NOT NULL
    CONSTRAINT "clients_first_source_check"
    CHECK ("first_source" IN ('instagram', 'artikel', 'iklan', 'referensi', 'pencarian', 'lainnya')),
  "first_source_detail" text,
  "owner_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "notes" text,
  "last_activity_on" date NOT NULL,
  "anonymized_at" timestamptz,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "clients_stage_idx" ON "clients" ("stage");
-- Finds clients without activity for a long time.
CREATE INDEX "clients_last_activity_idx" ON "clients" ("last_activity_on");

-- Contacts are part of their client. Every other table keeps a client from being deleted.
CREATE TABLE "client_contacts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "role_title" text,
  "email" text,
  "whatsapp_digits" text
    CONSTRAINT "client_contacts_whatsapp_digits_check" CHECK ("whatsapp_digits" ~ '^[1-9][0-9]{7,14}$'),
  "is_primary" boolean NOT NULL DEFAULT false,
  "is_billing" boolean NOT NULL DEFAULT false,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "client_contacts_client_idx" ON "client_contacts" ("client_id");
CREATE UNIQUE INDEX "client_contacts_primary_uidx" ON "client_contacts" ("client_id") WHERE "is_primary";
CREATE INDEX "client_contacts_whatsapp_digits_idx" ON "client_contacts" ("whatsapp_digits");
CREATE INDEX "client_contacts_email_idx" ON "client_contacts" (lower("email"));

CREATE TABLE "leads" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "source" text NOT NULL
    CONSTRAINT "leads_source_check"
    CHECK ("source" IN ('instagram', 'artikel', 'iklan', 'referensi', 'pencarian', 'lainnya')),
  "source_detail" text,
  "units" text[] NOT NULL DEFAULT '{}'
    CONSTRAINT "leads_units_check" CHECK ("units" <@ ARRAY[
      'strategy', 'creative', 'web-development', 'growth', 'social', 'data-analytics'
    ]),
  "stage" text NOT NULL DEFAULT 'baru'
    CONSTRAINT "leads_stage_check"
    CHECK ("stage" IN ('baru', 'dihubungi', 'konsultasi', 'proposal', 'menang', 'kalah')),
  -- The furthest open stage it ever had. It never goes back, also when the lead is lost.
  "reached_stage" text NOT NULL DEFAULT 'baru'
    CONSTRAINT "leads_reached_stage_check"
    CHECK ("reached_stage" IN ('baru', 'dihubungi', 'konsultasi', 'proposal')),
  "received_on" date NOT NULL,
  "next_action" text,
  "next_action_on" date,
  "owner_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "lost_reason" text,
  "closed_at" timestamptz,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "leads_lost_reason_check" CHECK ("stage" <> 'kalah' OR "lost_reason" IS NOT NULL)
);

CREATE INDEX "leads_client_idx" ON "leads" ("client_id");
CREATE INDEX "leads_stage_next_action_idx" ON "leads" ("stage", "next_action_on");

CREATE TABLE "lead_activities" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "lead_id" uuid NOT NULL REFERENCES "leads"("id") ON DELETE RESTRICT,
  "happened_on" date NOT NULL,
  "channel" text NOT NULL
    CONSTRAINT "lead_activities_channel_check"
    CHECK ("channel" IN ('whatsapp', 'email', 'telepon', 'pertemuan', 'lainnya')),
  "summary" text NOT NULL,
  "created_by" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "lead_activities_lead_idx" ON "lead_activities" ("lead_id", "happened_on" DESC);

-- Who holds access to what. Never add a column for a password or any other secret.
CREATE TABLE "client_access_records" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE RESTRICT,
  "service_name" text NOT NULL,
  "account_hint" text,
  "holder_name" text NOT NULL,
  "vault_reference" text,
  "granted_on" date NOT NULL,
  "revoked_on" date,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "client_access_records_client_idx" ON "client_access_records" ("client_id");

-- Without a client the renewal belongs to colonyhub itself.
CREATE TABLE "renewals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id" uuid REFERENCES "clients"("id") ON DELETE RESTRICT,
  "kind" text NOT NULL
    CONSTRAINT "renewals_kind_check" CHECK ("kind" IN ('domain', 'hosting', 'lisensi', 'kontrak', 'lainnya')),
  "name" text NOT NULL,
  "vendor" text,
  "expires_on" date NOT NULL,
  "cost" bigint CONSTRAINT "renewals_cost_check" CHECK ("cost" >= 0),
  "payer" text NOT NULL
    CONSTRAINT "renewals_payer_check" CHECK ("payer" IN ('klien', 'colonyhub')),
  "auto_renew" boolean NOT NULL DEFAULT false,
  "remind_days" integer[] NOT NULL DEFAULT '{30,14,7}'
    CONSTRAINT "renewals_remind_days_check" CHECK (
      1 <= ALL ("remind_days") AND 365 >= ALL ("remind_days") AND array_position("remind_days", NULL) IS NULL
    ),
  "status" text NOT NULL DEFAULT 'aktif'
    CONSTRAINT "renewals_status_check" CHECK ("status" IN ('aktif', 'dihentikan')),
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "renewals_client_idx" ON "renewals" ("client_id");
CREATE INDEX "renewals_status_expires_idx" ON "renewals" ("status", "expires_on");

-- No policies: the application connects as the table owner, every other role gets nothing.
ALTER TABLE "clients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "client_contacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "leads" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "lead_activities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "client_access_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "renewals" ENABLE ROW LEVEL SECURITY;
