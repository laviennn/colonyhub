-- Morning digest (Track 07, phase 8). One new table, and one new column on "users" that is off for
-- everyone: each person switches it on for themselves.

-- Give up after three seconds when someone is writing to "users": the whole file rolls back and can be
-- run again.
SET LOCAL lock_timeout = '3s';

ALTER TABLE "users" ADD COLUMN "digest_enabled" boolean NOT NULL DEFAULT false;

-- One row per person per day. Its key is what keeps two runs from sending two emails.
CREATE TABLE "daily_digests" (
  "digest_on" date NOT NULL,
  "recipient_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "status" text NOT NULL
    CONSTRAINT "daily_digests_status_check" CHECK ("status" IN ('mengirim', 'terkirim', 'gagal', 'kosong')),
  "attempts" integer NOT NULL DEFAULT 1
    CONSTRAINT "daily_digests_attempts_check" CHECK ("attempts" BETWEEN 1 AND 3),
  "provider_id" text,
  "sent_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("digest_on", "recipient_id"),
  CONSTRAINT "daily_digests_sent_check" CHECK (("status" = 'terkirim') = ("sent_at" IS NOT NULL))
);

-- No policies: the application connects as the table owner, every other role gets nothing.
ALTER TABLE "daily_digests" ENABLE ROW LEVEL SECURITY;
