-- Editorial scheduling, series covers, immutable snapshots, and RSS (implementation plan 06).
-- Additive only: preserves existing articles, slugs, timestamps, and redirects.

ALTER TABLE "articles"
  ADD COLUMN IF NOT EXISTS "series_key" text NOT NULL DEFAULT 'insights-default',
  ADD COLUMN IF NOT EXISTS "revision" integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "published_snapshot_id" uuid,
  ADD COLUMN IF NOT EXISTS "scheduled_snapshot_id" uuid,
  ADD COLUMN IF NOT EXISTS "scheduled_at" timestamptz;

CREATE TABLE IF NOT EXISTS "article_snapshots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "article_id" uuid NOT NULL REFERENCES "articles"("id") ON DELETE CASCADE,
  "revision" integer NOT NULL,
  "kind" text NOT NULL,
  "locale" "locale" NOT NULL,
  "translation_group_id" uuid NOT NULL,
  "slug" text NOT NULL,
  "title" text NOT NULL,
  "dek" text NOT NULL,
  "category_slug" text NOT NULL,
  "series_key" text NOT NULL DEFAULT 'insights-default',
  "cover_key" text NOT NULL DEFAULT 'insights-default:v1',
  "tag_slugs" jsonb,
  "author_id" uuid NOT NULL,
  "author_name" text NOT NULL,
  "author_role" text NOT NULL,
  "reviewer_id" uuid,
  "blocks_json" jsonb NOT NULL,
  "references_json" jsonb,
  "related_services" jsonb,
  "featured" boolean NOT NULL DEFAULT false,
  "seo_json" jsonb,
  "actor_id" text NOT NULL,
  "published_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "article_snapshots_kind_ck" CHECK ("kind" IN ('scheduled', 'published'))
);
CREATE INDEX IF NOT EXISTS "article_snapshots_article_created_idx"
  ON "article_snapshots" ("article_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "article_schedule_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "article_id" uuid NOT NULL REFERENCES "articles"("id") ON DELETE CASCADE,
  "snapshot_id" uuid NOT NULL REFERENCES "article_snapshots"("id") ON DELETE CASCADE,
  "scheduled_at" timestamptz NOT NULL,
  "status" text NOT NULL DEFAULT 'pending',
  "actor_id" text NOT NULL,
  "published_at" timestamptz,
  "attempts" integer NOT NULL DEFAULT 0,
  "last_error" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "article_schedule_jobs_status_ck"
    CHECK ("status" IN ('pending', 'published', 'cancelled', 'superseded', 'failed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "article_schedule_jobs_one_pending_uidx"
  ON "article_schedule_jobs" ("article_id")
  WHERE "status" = 'pending';
CREATE INDEX IF NOT EXISTS "article_schedule_jobs_due_idx"
  ON "article_schedule_jobs" ("status", "scheduled_at" ASC);

CREATE TABLE IF NOT EXISTS "article_revalidation_queue" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "article_id" uuid NOT NULL REFERENCES "articles"("id") ON DELETE CASCADE,
  "operation_key" text NOT NULL UNIQUE,
  "paths_json" jsonb NOT NULL,
  "status" text NOT NULL DEFAULT 'pending',
  "attempts" integer NOT NULL DEFAULT 0,
  "last_error" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "sent_at" timestamptz,
  CONSTRAINT "article_revalidation_queue_status_ck"
    CHECK ("status" IN ('pending', 'sent', 'failed'))
);
CREATE INDEX IF NOT EXISTS "article_revalidation_queue_status_idx"
  ON "article_revalidation_queue" ("status", "created_at" ASC);

-- Fast RSS feed projection index per locale ordered by published_at DESC, id DESC
CREATE INDEX IF NOT EXISTS "articles_rss_published_idx"
  ON "articles" ("locale", "published_at" DESC, "id" DESC)
  WHERE "published_snapshot_id" IS NOT NULL;

-- Backfill immutable published snapshots for already-published articles preserving slug, published_at, and byline.
WITH inserted AS (
  INSERT INTO "article_snapshots" (
    "article_id",
    "revision",
    "kind",
    "locale",
    "translation_group_id",
    "slug",
    "title",
    "dek",
    "category_slug",
    "series_key",
    "cover_key",
    "tag_slugs",
    "author_id",
    "author_name",
    "author_role",
    "reviewer_id",
    "blocks_json",
    "references_json",
    "related_services",
    "featured",
    "seo_json",
    "actor_id",
    "published_at"
  )
  SELECT
    a."id",
    a."revision",
    'published',
    a."locale",
    a."translation_group_id",
    a."slug",
    a."title",
    a."dek",
    a."category_slug",
    COALESCE(a."series_key", 'insights-default'),
    'insights-default:v1',
    a."tag_slugs",
    a."author_id",
    COALESCE(au."display_name", 'colonyhub Editorial'),
    COALESCE(au."role", 'Editorial Team'),
    a."reviewer_id",
    a."content_json",
    a."references_json",
    a."related_services",
    a."featured",
    a."seo_json",
    'migration:0004',
    COALESCE(a."published_at", a."created_at")
  FROM "articles" a
  LEFT JOIN "authors" au ON au."id" = a."author_id"
  WHERE a."status" = 'published' AND a."published_snapshot_id" IS NULL
  RETURNING "id", "article_id"
)
UPDATE "articles" a
SET "published_snapshot_id" = inserted."id"
FROM inserted
WHERE a."id" = inserted."article_id";
