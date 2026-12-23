-- Projects and team (Track 07, phase 4): the people who do the work, the projects of clients with their
-- deliverables, milestones, review points, links and monthly cycles. New tables only: the deployed code
-- does not notice them. The table "projects" is something else, the public portfolio.

-- A foreign key to users, clients, leads or proposal_versions waits for the writes on that table, and
-- every later write waits behind it. Give up after three seconds instead: the whole file rolls back and
-- can be run again.
SET LOCAL lock_timeout = '3s';

-- Someone who does work, with or without an account.
CREATE TABLE "team_members" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" text NOT NULL,
  "kind" text NOT NULL
    CONSTRAINT "team_members_kind_check" CHECK ("kind" IN ('tim', 'freelancer')),
  "user_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "units" text[] NOT NULL DEFAULT '{}'
    CONSTRAINT "team_members_units_check" CHECK ("units" <@ ARRAY[
      'strategy', 'creative', 'web-development', 'growth', 'social', 'data-analytics'
    ]),
  "max_active" integer NOT NULL DEFAULT 5
    CONSTRAINT "team_members_max_active_check" CHECK ("max_active" BETWEEN 1 AND 50),
  "default_rate" bigint CONSTRAINT "team_members_default_rate_check" CHECK ("default_rate" >= 0),
  "rate_unit" text
    CONSTRAINT "team_members_rate_unit_check" CHECK ("rate_unit" IN ('proyek', 'bulan', 'jam')),
  "email" text,
  "whatsapp_digits" text
    CONSTRAINT "team_members_whatsapp_digits_check" CHECK ("whatsapp_digits" ~ '^[1-9][0-9]{7,14}$'),
  "status" text NOT NULL DEFAULT 'aktif'
    CONSTRAINT "team_members_status_check" CHECK ("status" IN ('aktif', 'nonaktif')),
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  -- An amount alone does not say whether it is for an hour or a month.
  CONSTRAINT "team_members_rate_check" CHECK ("default_rate" IS NULL OR "rate_unit" IS NOT NULL)
);

CREATE UNIQUE INDEX "team_members_user_uidx" ON "team_members" ("user_id");

CREATE TABLE "client_projects" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id" uuid NOT NULL REFERENCES "clients"("id") ON DELETE RESTRICT,
  "lead_id" uuid REFERENCES "leads"("id") ON DELETE RESTRICT,
  -- The version that the client approved. Null for a project that was made by hand.
  "proposal_version_id" uuid REFERENCES "proposal_versions"("id") ON DELETE RESTRICT,
  "name" text NOT NULL,
  "model" text NOT NULL
    CONSTRAINT "client_projects_model_check" CHECK ("model" IN ('seed', 'grow', 'scale')),
  "units" text[] NOT NULL
    CONSTRAINT "client_projects_units_check" CHECK ("units" <@ ARRAY[
      'strategy', 'creative', 'web-development', 'growth', 'social', 'data-analytics'
    ]),
  "stage" text NOT NULL
    CONSTRAINT "client_projects_stage_check" CHECK ("stage" IN ('discover', 'define', 'create', 'improve')),
  "status" text NOT NULL DEFAULT 'berjalan'
    CONSTRAINT "client_projects_status_check" CHECK ("status" IN ('berjalan', 'jeda', 'selesai', 'batal')),
  "lead_member_id" uuid REFERENCES "team_members"("id") ON DELETE RESTRICT,
  "start_on" date NOT NULL,
  "due_on" date,
  "closed_on" date,
  "cancel_reason" text,
  "notes" text,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "client_projects_due_check" CHECK ("due_on" >= "start_on"),
  CONSTRAINT "client_projects_closed_check" CHECK (("status" IN ('selesai', 'batal')) = ("closed_on" IS NOT NULL)),
  CONSTRAINT "client_projects_cancel_reason_check" CHECK (("status" = 'batal') = ("cancel_reason" IS NOT NULL))
);

-- One approval makes one project, whatever happens twice.
CREATE UNIQUE INDEX "client_projects_proposal_version_uidx" ON "client_projects" ("proposal_version_id");
CREATE INDEX "client_projects_status_stage_idx" ON "client_projects" ("status", "stage");
CREATE INDEX "client_projects_client_idx" ON "client_projects" ("client_id");

CREATE TABLE "project_deliverables" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  "unit" text NOT NULL
    CONSTRAINT "project_deliverables_unit_check" CHECK (
      "unit" IN ('strategy', 'creative', 'web-development', 'growth', 'social', 'data-analytics')
    ),
  "title" text NOT NULL,
  "status" text NOT NULL DEFAULT 'belum'
    CONSTRAINT "project_deliverables_status_check"
    CHECK ("status" IN ('belum', 'dikerjakan', 'review', 'selesai')),
  "assignee_id" uuid REFERENCES "team_members"("id") ON DELETE RESTRICT,
  "due_on" date,
  "link_url" text,
  "sort" integer NOT NULL,
  -- The id of its row in the scope of the approved proposal.
  "source_scope_id" uuid,
  -- What the client asked for when it did not approve.
  "client_note" text,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "project_deliverables_assignee_status_idx" ON "project_deliverables" ("assignee_id", "status");
CREATE INDEX "project_deliverables_project_sort_idx" ON "project_deliverables" ("project_id", "sort");

-- Steps of the work and moments to bill. One with an amount is billed once.
CREATE TABLE "project_milestones" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "due_on" date,
  "amount" bigint CONSTRAINT "project_milestones_amount_check" CHECK ("amount" >= 0),
  "bill_when" text NOT NULL DEFAULT 'selesai'
    CONSTRAINT "project_milestones_bill_when_check" CHECK ("bill_when" IN ('selesai', 'tanggal')),
  "status" text NOT NULL DEFAULT 'belum'
    CONSTRAINT "project_milestones_status_check" CHECK ("status" IN ('belum', 'selesai')),
  "completed_on" date,
  "sort" integer NOT NULL,
  -- The ids of the step and of the installment in the approved proposal that it comes from. A step can be
  -- without an installment, and the other way around. Both are null for one that was added by hand.
  "source_milestone_id" uuid,
  "source_installment_id" uuid,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  -- What is billed by date needs one, or it would never be billed.
  CONSTRAINT "project_milestones_bill_date_check" CHECK ("bill_when" <> 'tanggal' OR "due_on" IS NOT NULL),
  CONSTRAINT "project_milestones_completed_check" CHECK (("status" = 'selesai') = ("completed_on" IS NOT NULL))
);

CREATE INDEX "project_milestones_project_sort_idx" ON "project_milestones" ("project_id", "sort");

-- When the client is asked to look at the work.
CREATE TABLE "project_review_points" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "planned_on" date NOT NULL,
  "done_on" date,
  "review_link_id" uuid REFERENCES "review_links"("id") ON DELETE RESTRICT,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "project_review_points_project_planned_idx" ON "project_review_points" ("project_id", "planned_on");

CREATE TABLE "project_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  "label" text NOT NULL,
  "url" text NOT NULL,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "project_links_project_idx" ON "project_links" ("project_id");

-- One month of a project that continues. The focus is empty until someone has decided on it.
CREATE TABLE "project_cycles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL REFERENCES "client_projects"("id") ON DELETE RESTRICT,
  "period" text NOT NULL
    CONSTRAINT "project_cycles_period_check" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  "focus" text NOT NULL,
  "status" text NOT NULL DEFAULT 'berjalan'
    CONSTRAINT "project_cycles_status_check" CHECK ("status" IN ('berjalan', 'selesai')),
  "summary" text,
  "revision" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX "project_cycles_period_uidx" ON "project_cycles" ("project_id", "period");

-- No policies: the application connects as the table owner, every other role gets nothing.
ALTER TABLE "team_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "client_projects" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_deliverables" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_milestones" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_review_points" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_cycles" ENABLE ROW LEVEL SECURITY;
