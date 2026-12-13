-- Public site settings (implementation plan 05): immutable published snapshots and an audit trail.
-- Additive only: the draft and published pointer reuse "site_settings" under key 'public-site:v1',
-- separate from the existing 'tracking' key, which this migration does not touch.
CREATE TABLE IF NOT EXISTS "site_settings_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "namespace" text NOT NULL,
  "version_no" integer NOT NULL,
  "overrides_json" jsonb NOT NULL,
  "kind" text NOT NULL,
  "restored_from" uuid,
  "actor_id" text NOT NULL,
  "operation_id" text NOT NULL,
  "sync_status" text DEFAULT 'pending' NOT NULL,
  "sync_attempts" integer DEFAULT 0 NOT NULL,
  "last_sync_error" text,
  "synced_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "site_settings_versions_kind_ck" CHECK ("kind" IN ('publish', 'restore')),
  CONSTRAINT "site_settings_versions_sync_ck" CHECK ("sync_status" IN ('pending', 'synced', 'failed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "site_settings_versions_ns_no_uq" ON "site_settings_versions" ("namespace", "version_no");
CREATE UNIQUE INDEX IF NOT EXISTS "site_settings_versions_ns_op_uq" ON "site_settings_versions" ("namespace", "operation_id");

CREATE TABLE IF NOT EXISTS "site_settings_audit" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "namespace" text NOT NULL,
  "actor_id" text NOT NULL,
  "action" text NOT NULL,
  "result" text NOT NULL,
  "fields_json" jsonb,
  "version_id" uuid,
  "revision" integer,
  "correlation_id" text,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "site_settings_audit_ns_created_idx" ON "site_settings_audit" ("namespace", "created_at" DESC);
