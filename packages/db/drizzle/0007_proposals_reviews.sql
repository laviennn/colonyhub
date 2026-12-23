-- Proposals (Track 07, phase 3): the profile of colonyhub itself, document numbers, proposals with the
-- versions that were sent, and the links and decisions of clients. New tables only: the deployed code
-- does not notice them.

-- A foreign key to users, clients or leads waits for the writes on that table, and every later write
-- waits behind it. Give up after three seconds instead: the whole file rolls back and can be run again.
SET LOCAL lock_timeout = '3s';

-- One row. It is made by the first save, never here: nobody but the owner knows what belongs in it.
CREATE TABLE "business_profile" (
  "id" smallint PRIMARY KEY DEFAULT 1
    CONSTRAINT "business_profile_id_check" CHECK ("id" = 1),
  "legal_name" text NOT NULL,
  "address" text NOT NULL,
  "email" text NOT NULL,
  "phone" text NOT NULL,
  "tax_id" text,
  -- [{ bank, number, holder }]
  "bank_accounts" jsonb NOT NULL DEFAULT '[]'::jsonb
    CONSTRAINT "business_profile_bank_accounts_check" CHECK (jsonb_typeof("bank_accounts") = 'array'),
  -- { id, en }
  "document_footer" jsonb NOT NULL
    CONSTRAINT "business_profile_document_footer_check" CHECK (jsonb_typeof("document_footer") = 'object'),
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- The last number given out per kind of document and year.
CREATE TABLE "document_counters" (
  "kind" text NOT NULL
    CONSTRAINT "document_counters_kind_check" CHECK ("kind" IN ('PRO', 'INV')),
  "year" integer NOT NULL
    CONSTRAINT "document_counters_year_check" CHECK ("year" BETWEEN 2000 AND 2100),
  "last_no" integer NOT NULL
    CONSTRAINT "document_counters_last_no_check" CHECK ("last_no" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("kind", "year")
);

CREATE TABLE "proposals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE RESTRICT,
  "lead_id" uuid REFERENCES "leads"("id") ON DELETE RESTRICT,
  -- Given when it is sent for the first time.
  "number" text,
  "title" text NOT NULL,
  "model" text NOT NULL
    CONSTRAINT "proposals_model_check" CHECK ("model" IN ('seed', 'grow', 'scale')),
  "locale" text NOT NULL
    CONSTRAINT "proposals_locale_check" CHECK ("locale" IN ('id', 'en')),
  "status" text NOT NULL DEFAULT 'draft'
    CONSTRAINT "proposals_status_check" CHECK (
      "status" IN ('draft', 'terkirim', 'disetujui', 'ditolak', 'revisi', 'kedaluwarsa', 'dibatalkan')
    ),
  "draft_json" jsonb NOT NULL,
  -- The version_no that was sent last, 0 before the first time.
  "current_version" integer NOT NULL DEFAULT 0
    CONSTRAINT "proposals_current_version_check" CHECK ("current_version" >= 0),
  "valid_until" date,
  "decided_at" timestamptz,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  -- The number comes with the first version and stays, also when the proposal is a draft again.
  CONSTRAINT "proposals_number_check" CHECK (("number" IS NULL) = ("current_version" = 0)),
  CONSTRAINT "proposals_sent_check" CHECK ("status" IN ('draft', 'dibatalkan') OR "current_version" >= 1),
  CONSTRAINT "proposals_approved_check" CHECK ("status" <> 'disetujui' OR "decided_at" IS NOT NULL)
);

CREATE UNIQUE INDEX "proposals_number_uidx" ON "proposals" ("number");
CREATE INDEX "proposals_client_idx" ON "proposals" ("client_id");
CREATE INDEX "proposals_lead_idx" ON "proposals" ("lead_id");
CREATE INDEX "proposals_status_valid_until_idx" ON "proposals" ("status", "valid_until");

-- What a client was sent, and what projects and invoices are made from.
CREATE TABLE "proposal_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "proposal_id" uuid NOT NULL REFERENCES "proposals"("id") ON DELETE RESTRICT,
  "version_no" integer NOT NULL
    CONSTRAINT "proposal_versions_version_no_check" CHECK ("version_no" >= 1),
  "content_json" jsonb NOT NULL,
  "content_hash" text NOT NULL,
  "once_total" bigint NOT NULL
    CONSTRAINT "proposal_versions_once_total_check" CHECK ("once_total" >= 0),
  "monthly_total" bigint NOT NULL
    CONSTRAINT "proposal_versions_monthly_total_check" CHECK ("monthly_total" >= 0),
  "sent_at" timestamptz NOT NULL,
  "sent_by" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX "proposal_versions_number_uidx" ON "proposal_versions" ("proposal_id", "version_no");

-- Also for whoever repairs data by hand: the client agreed to exactly this text and these amounts.
CREATE FUNCTION "refuse_proposal_version_change"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'A proposal version that was sent can never change.' USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "proposal_versions_final" BEFORE UPDATE OR DELETE ON "proposal_versions"
  FOR EACH ROW EXECUTE FUNCTION "refuse_proposal_version_change"();

-- One link opens one document for a client, without an account. target_id is a proposal, a deliverable,
-- a client, a report, a portfolio item or a testimonial, so it has no foreign key.
CREATE TABLE "review_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "kind" text NOT NULL
    CONSTRAINT "review_links_kind_check"
    CHECK ("kind" IN ('proposal', 'deliverable', 'content', 'report', 'portfolio', 'testimonial')),
  "target_id" uuid NOT NULL,
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE RESTRICT,
  "locale" text NOT NULL
    CONSTRAINT "review_links_locale_check" CHECK ("locale" IN ('id', 'en')),
  -- SHA-256 in hex. The check keeps the token itself out.
  "token_hash" text NOT NULL
    CONSTRAINT "review_links_token_hash_check" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
  "snapshot_json" jsonb NOT NULL,
  "snapshot_hash" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "revoke_reason" text
    CONSTRAINT "review_links_revoke_reason_check" CHECK ("revoke_reason" IN ('manual', 'diganti')),
  "first_opened_at" timestamptz,
  "created_by" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "review_links_revoked_check" CHECK (("revoked_at" IS NULL) = ("revoke_reason" IS NULL))
);

CREATE UNIQUE INDEX "review_links_token_hash_uidx" ON "review_links" ("token_hash");
CREATE INDEX "review_links_target_idx" ON "review_links" ("kind", "target_id");
CREATE INDEX "review_links_client_idx" ON "review_links" ("client_id");

CREATE TABLE "review_decisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "link_id" uuid NOT NULL REFERENCES "review_links"("id") ON DELETE RESTRICT,
  -- A link with several items, such as a month of content, gets a decision for each.
  "item_ref" text NOT NULL DEFAULT 'utama',
  "decision" text NOT NULL
    CONSTRAINT "review_decisions_decision_check" CHECK ("decision" IN ('setuju', 'revisi', 'tolak')),
  "note" text,
  "payload_json" jsonb,
  "decided_by_name" text NOT NULL,
  "decided_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX "review_decisions_item_uidx" ON "review_decisions" ("link_id", "item_ref");

-- No policies: the application connects as the table owner, every other role gets nothing.
ALTER TABLE "business_profile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "document_counters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "proposals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "proposal_versions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "review_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "review_decisions" ENABLE ROW LEVEL SECURITY;
