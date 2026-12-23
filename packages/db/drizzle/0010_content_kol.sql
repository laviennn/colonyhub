-- Content calendar and creators (Track 07, phase 6). New tables only: the deployed code does not notice
-- them. Amounts are whole Rupiah.

-- Give up after three seconds when someone is writing to a referenced table: the whole file rolls back
-- and can be run again.
SET LOCAL lock_timeout = '3s';

CREATE TABLE "content_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE RESTRICT,
  "project_id" uuid REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  "channel" text NOT NULL
    CONSTRAINT "content_items_channel_check" CHECK (
      "channel" IN ('instagram', 'tiktok', 'youtube', 'linkedin', 'facebook', 'x', 'blog', 'lainnya')
    ),
  "format" text NOT NULL
    CONSTRAINT "content_items_format_check"
    CHECK ("format" IN ('feed', 'story', 'reels', 'video', 'artikel', 'lainnya')),
  "title" text NOT NULL,
  "brief" text,
  "caption" text,
  "asset_url" text,
  "status" text NOT NULL DEFAULT 'ide'
    CONSTRAINT "content_items_status_check" CHECK (
      "status" IN ('ide', 'dikerjakan', 'menunggu_klien', 'disetujui', 'dijadwalkan', 'tayang', 'batal')
    ),
  "planned_on" date,
  -- In Jakarta time, as HH:MM.
  "planned_time" text
    CONSTRAINT "content_items_planned_time_check" CHECK ("planned_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  "published_url" text,
  -- What the client asked for when it did not approve.
  "client_note" text,
  "assignee_id" uuid REFERENCES "team_members"("id") ON DELETE RESTRICT,
  -- Rises when something the client approves changes, so an answer to the old text no longer counts.
  "review_revision" integer NOT NULL DEFAULT 1,
  -- The latest link this was sent with. An answer through an earlier one no longer counts.
  "review_link_id" uuid REFERENCES "review_links"("id") ON DELETE RESTRICT,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "content_items_planned_check" CHECK ("status" <> 'dijadwalkan' OR "planned_on" IS NOT NULL),
  CONSTRAINT "content_items_published_check" CHECK ("status" <> 'tayang' OR "published_url" IS NOT NULL),
  CONSTRAINT "content_items_waiting_check" CHECK ("status" <> 'menunggu_klien' OR "review_link_id" IS NOT NULL)
);

CREATE INDEX "content_items_client_planned_idx" ON "content_items" ("client_id", "planned_on");
CREATE INDEX "content_items_status_planned_idx" ON "content_items" ("status", "planned_on");

-- Creators. Email, number and notes are personal data for people who may open the creators.
CREATE TABLE "kols" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" text NOT NULL,
  -- [{ platform, handle, followers, followersAsOf }]
  "platforms" jsonb NOT NULL DEFAULT '[]',
  "niches" text[] NOT NULL DEFAULT '{}',
  "city" text,
  "email" text,
  "whatsapp_digits" text
    CONSTRAINT "kols_whatsapp_digits_check" CHECK ("whatsapp_digits" ~ '^[1-9][0-9]{7,14}$'),
  -- [{ label, amount, validFrom }]
  "rates" jsonb NOT NULL DEFAULT '[]',
  "notes" text,
  "status" text NOT NULL DEFAULT 'aktif'
    CONSTRAINT "kols_status_check" CHECK ("status" IN ('aktif', 'arsip')),
  "anonymized_at" timestamptz,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "kol_campaigns" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE RESTRICT,
  "project_id" uuid REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  "name" text NOT NULL,
  "brief" text NOT NULL DEFAULT '',
  "starts_on" date,
  "ends_on" date,
  "budget" bigint CONSTRAINT "kol_campaigns_budget_check" CHECK ("budget" >= 0),
  -- Whose money pays the fees: of colonyhub, or passed on for the client.
  "fund" text NOT NULL
    CONSTRAINT "kol_campaigns_fund_check" CHECK ("fund" IN ('bisnis', 'titipan')),
  "status" text NOT NULL DEFAULT 'rencana'
    CONSTRAINT "kol_campaigns_status_check" CHECK ("status" IN ('rencana', 'berjalan', 'selesai', 'batal')),
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "kol_campaigns_ends_check" CHECK ("ends_on" >= "starts_on")
);

CREATE INDEX "kol_campaigns_client_idx" ON "kol_campaigns" ("client_id");

-- The work of one creator in a campaign.
CREATE TABLE "kol_placements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "campaign_id" uuid NOT NULL REFERENCES "kol_campaigns"("id") ON DELETE RESTRICT,
  "kol_id" uuid NOT NULL REFERENCES "kols"("id") ON DELETE RESTRICT,
  "deliverable" text NOT NULL,
  "agreed_fee" bigint CONSTRAINT "kol_placements_agreed_fee_check" CHECK ("agreed_fee" >= 0),
  "status" text NOT NULL DEFAULT 'ditawarkan'
    CONSTRAINT "kol_placements_status_check"
    CHECK ("status" IN ('ditawarkan', 'disepakati', 'tayang', 'dibayar', 'batal')),
  "due_on" date,
  "post_url" text,
  -- [{ metric, value, source, recordedOn }]
  "results" jsonb NOT NULL DEFAULT '[]',
  -- The expense that paid the fee.
  "expense_id" uuid REFERENCES "expenses"("id") ON DELETE RESTRICT,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "kol_placements_fee_check" CHECK ("status" IN ('ditawarkan', 'batal') OR "agreed_fee" IS NOT NULL),
  CONSTRAINT "kol_placements_paid_check" CHECK (("status" = 'dibayar') = ("expense_id" IS NOT NULL))
);

CREATE INDEX "kol_placements_campaign_idx" ON "kol_placements" ("campaign_id");
CREATE INDEX "kol_placements_kol_idx" ON "kol_placements" ("kol_id");
-- One expense pays one fee.
CREATE UNIQUE INDEX "kol_placements_expense_uidx" ON "kol_placements" ("expense_id");

-- No policies: the application connects as the table owner, every other role gets nothing.
ALTER TABLE "content_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kols" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kol_campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kol_placements" ENABLE ROW LEVEL SECURITY;
