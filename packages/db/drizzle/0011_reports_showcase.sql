-- Reports, portfolio and testimonials (Track 07, phase 7). New tables, and new columns on "projects",
-- which is the portfolio of the public site. What is stored there keeps its values.

-- Give up after three seconds when someone is writing to a referenced table: the whole file rolls back
-- and can be run again.
SET LOCAL lock_timeout = '3s';

CREATE TABLE "client_reports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE RESTRICT,
  "project_id" uuid NOT NULL REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  "period" text NOT NULL
    CONSTRAINT "client_reports_period_check" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  "locale" text NOT NULL CONSTRAINT "client_reports_locale_check" CHECK ("locale" IN ('id', 'en')),
  "status" text NOT NULL DEFAULT 'draft'
    CONSTRAINT "client_reports_status_check" CHECK ("status" IN ('draft', 'dibagikan')),
  "content_json" jsonb NOT NULL,
  "shared_at" timestamptz,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "client_reports_shared_check" CHECK (("status" = 'dibagikan') = ("shared_at" IS NOT NULL))
);

CREATE UNIQUE INDEX "client_reports_project_period_uidx" ON "client_reports" ("project_id", "period");
CREATE INDEX "client_reports_client_idx" ON "client_reports" ("client_id");

ALTER TABLE "projects"
  ADD COLUMN "client_project_id" uuid REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  -- The link with which the client permitted what the draft shows now.
  ADD COLUMN "permission_link_id" uuid REFERENCES "review_links"("id") ON DELETE RESTRICT,
  ADD COLUMN "permission_note" text,
  ADD COLUMN "withdrawn_at" timestamptz,
  ADD COLUMN "withdraw_reason" text,
  ADD COLUMN "revision" integer NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX "projects_client_project_uidx" ON "projects" ("client_project_id");

CREATE TABLE "testimonials" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE RESTRICT,
  "client_project_id" uuid REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  "review_link_id" uuid REFERENCES "review_links"("id") ON DELETE RESTRICT,
  "locale" text NOT NULL CONSTRAINT "testimonials_locale_check" CHECK ("locale" IN ('id', 'en')),
  -- Only the client writes the quote, through the link.
  "quote" text,
  "translation" text,
  "person_name" text,
  "person_role" text,
  "units" text[] NOT NULL DEFAULT '{}',
  "status" text NOT NULL DEFAULT 'diminta'
    CONSTRAINT "testimonials_status_check" CHECK ("status" IN ('diminta', 'diterima', 'terbit', 'ditarik')),
  "consent_at" timestamptz,
  "published_at" timestamptz,
  "withdraw_reason" text,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "testimonials_consent_check" CHECK (
    "status" IN ('diminta', 'ditarik')
    OR ("quote" IS NOT NULL AND "person_name" IS NOT NULL AND "consent_at" IS NOT NULL)
  )
);

CREATE INDEX "testimonials_client_idx" ON "testimonials" ("client_id");
CREATE INDEX "testimonials_client_project_idx" ON "testimonials" ("client_project_id");
CREATE INDEX "testimonials_status_idx" ON "testimonials" ("status");

-- What the public site still has to hear about. One call to the site closes every job that waits.
CREATE TABLE "public_sync_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "reason" text NOT NULL
    CONSTRAINT "public_sync_jobs_reason_check" CHECK ("reason" IN ('portofolio', 'testimoni', 'anonimkan')),
  "status" text NOT NULL DEFAULT 'menunggu'
    CONSTRAINT "public_sync_jobs_status_check" CHECK ("status" IN ('menunggu', 'terkirim', 'gagal')),
  "attempts" integer NOT NULL DEFAULT 0,
  "last_error" text,
  "sent_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "public_sync_jobs_status_idx" ON "public_sync_jobs" ("status");

-- No policies: the application connects as the table owner, every other role gets nothing.
ALTER TABLE "client_reports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "testimonials" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public_sync_jobs" ENABLE ROW LEVEL SECURITY;
