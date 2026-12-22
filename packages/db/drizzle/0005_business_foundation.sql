-- Business Command Center foundation (Track 07, phase 1): admin accounts and sessions, rate limits,
-- mutation log, audit, stored files, worker runs, and row level security on every table.
-- Additive only: the deployed code keeps working on this schema.

-- Changing a table waits for the queries using it, and every later query waits behind that. Give up
-- after three seconds instead: the whole file rolls back and can be run again.
SET LOCAL lock_timeout = '3s';

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'active'
    CONSTRAINT "users_status_check" CHECK ("status" IN ('active', 'disabled')),
  ADD COLUMN IF NOT EXISTS "must_change_password" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "password_changed_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_login_at" timestamptz;

ALTER TABLE "sessions"
  ADD COLUMN IF NOT EXISTS "last_seen_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "device_label" text;

CREATE INDEX IF NOT EXISTS "sessions_user_id_idx" ON "sessions" ("user_id");

CREATE TABLE IF NOT EXISTS "rate_limits" (
  "bucket" text NOT NULL,
  "window_start" timestamptz NOT NULL,
  "hits" integer NOT NULL DEFAULT 1,
  PRIMARY KEY ("bucket", "window_start")
);

CREATE TABLE IF NOT EXISTS "business_operations" (
  "operation_id" text PRIMARY KEY,
  "actor_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "kind" text NOT NULL,
  "input_hash" text NOT NULL,
  "entity_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

-- Append-only, so there is no updated_at.
CREATE TABLE IF NOT EXISTS "business_audit" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "actor_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "actor_label" text NOT NULL,
  "action" text NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" text,
  "fields" text[] NOT NULL DEFAULT '{}',
  "result" text NOT NULL CHECK ("result" IN ('ok', 'denied', 'conflict', 'error')),
  "correlation_id" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "business_audit_entity_idx"
  ON "business_audit" ("entity_type", "entity_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "stored_files" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "store" text NOT NULL CHECK ("store" IN ('private', 'public')),
  "pathname" text NOT NULL UNIQUE,
  "original_name" text NOT NULL,
  "content_type" text NOT NULL,
  "byte_size" integer NOT NULL CHECK ("byte_size" >= 0),
  "sha256" text NOT NULL,
  "owner_type" text,
  "owner_id" uuid,
  "uploaded_by" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "deleted_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "stored_files_owner_check" CHECK (("owner_type" IS NULL) = ("owner_id" IS NULL))
);

CREATE INDEX IF NOT EXISTS "stored_files_owner_idx" ON "stored_files" ("owner_type", "owner_id");

CREATE TABLE IF NOT EXISTS "worker_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "job" text NOT NULL CHECK ("job" IN ('publish-scheduled', 'business-daily')),
  "started_at" timestamptz NOT NULL,
  "finished_at" timestamptz,
  "status" text NOT NULL CHECK ("status" IN ('ok', 'error')),
  "summary" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "worker_runs_job_started_idx" ON "worker_runs" ("job", "started_at" DESC);

-- The public portfolio table. Some databases already have it, created outside these migrations.
CREATE TABLE IF NOT EXISTS "projects" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "slug" text NOT NULL UNIQUE,
  "title" text NOT NULL,
  "status" "publish_status" NOT NULL DEFAULT 'draft',
  "kind" "project_kind" NOT NULL DEFAULT 'client',
  "client_name" text,
  "year" integer,
  "summary" text NOT NULL,
  "hero_image_json" jsonb,
  "service_slugs" jsonb,
  "body_json" jsonb,
  "permissions_approved" boolean NOT NULL DEFAULT false,
  "featured" boolean NOT NULL DEFAULT false,
  "seo_json" jsonb,
  "published_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- No policies: the application connects as the table owner, every other role gets nothing.
DO $$
DECLARE
  existing record;
BEGIN
  FOR existing IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', existing.tablename);
  END LOOP;
END $$;
