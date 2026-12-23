import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type {
  BankAccount,
  BillWhen,
  BusinessProfile,
  ClientKind,
  ClientLocale,
  ClientStage,
  CycleStatus,
  DeliverableStatus,
  ExpenseFund,
  InvoiceBillingSnapshot,
  InvoiceKind,
  InvoiceLineInput,
  InvoiceStatus,
  LeadChannel,
  LeadSource,
  LeadStage,
  LineKind,
  MilestoneStatus,
  Model,
  MoneyStatus,
  OpenLeadStage,
  PaymentMethod,
  Period,
  ProjectStage,
  ProjectStatus,
  ProposalDraft,
  ProposalStatus,
  RateUnit,
  RenewalKind,
  RenewalPayer,
  RenewalStatus,
  RetainerStatus,
  ReviewDecision,
  ReviewKind,
  ReviewRevokeReason,
  TeamKind,
  TeamStatus,
  UnitSlug,
} from '@colonyhub/content/business';
import type {
  CampaignFund,
  CampaignStatus,
  ContentChannel,
  ContentFormat,
  ContentStatus,
  KolRate,
  KolStatus,
  PlacementResult,
  PlacementStatus,
  PlatformAccount,
} from '@colonyhub/content/business';
import { readStoredDraft } from '@colonyhub/content/business';
import { users } from '../schema';

/** What a proposal says. One from before its scope had headings is read as if it had them. */
const proposalContent = customType<{ data: ProposalDraft; driverData: string }>({
  dataType: () => 'jsonb',
  toDriver: (draft) => JSON.stringify(draft),
  fromDriver: (stored: unknown) => readStoredDraft((typeof stored === 'string' ? JSON.parse(stored) : stored) as ProposalDraft),
});

/**
 * Business Command Center foundation (Track 07).
 */
export const businessOperations = pgTable(
  'business_operations',
  {
    operationId: text('operation_id').primaryKey(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'restrict' }),
    kind: text('kind').notNull(),
    /** SHA-256 of what was sent, so the same id cannot stand for two different changes. */
    inputHash: text('input_hash').notNull(),
    entityId: uuid('entity_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  // Added by 0006, for anonymizeClient.
  (t) => [index('business_operations_entity_idx').on(t.entityId)],
);

/**
 * Append-only: who did what to which record. `fields` holds field names, never what someone typed.
 * One entry carries a value: extending a renewal adds `expiresOn.old:<date>`, its only record.
 */
export const businessAudit = pgTable(
  'business_audit',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'restrict' }),
    actorLabel: text('actor_label').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    fields: text('fields').array().notNull().default([]),
    result: text('result').$type<'ok' | 'denied' | 'conflict' | 'error'>().notNull(),
    correlationId: text('correlation_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('business_audit_entity_idx').on(t.entityType, t.entityId, t.createdAt.desc())],
);

export const storedFiles = pgTable(
  'stored_files',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    store: text('store').$type<'private' | 'public'>().notNull(),
    pathname: text('pathname').notNull().unique(),
    originalName: text('original_name').notNull(),
    contentType: text('content_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    sha256: text('sha256').notNull(),
    ownerType: text('owner_type'),
    ownerId: uuid('owner_id'),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('stored_files_owner_idx').on(t.ownerType, t.ownerId)],
);

export const workerRuns = pgTable(
  'worker_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    job: text('job').$type<'publish-scheduled' | 'business-daily'>().notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    status: text('status').$type<'ok' | 'error'>().notNull(),
    summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('worker_runs_job_started_idx').on(t.job, t.startedAt.desc())],
);

/** Clients and leads (phase 2). The CHECK constraints are in 0006_clients_leads.sql. */
export const clients = pgTable(
  'clients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    kind: text('kind').$type<ClientKind>().notNull(),
    stage: text('stage').$type<ClientStage>().notNull().default('prospek'),
    /** Someone set the stage to `klien` directly, so no lead that is opened again takes it away. */
    enteredAsClient: boolean('entered_as_client').notNull().default(false),
    locale: text('locale').$type<ClientLocale>().notNull().default('id'),
    industry: text('industry'),
    website: text('website'),
    billingName: text('billing_name'),
    billingAddress: text('billing_address'),
    taxId: text('tax_id'),
    firstSource: text('first_source').$type<LeadSource>().notNull(),
    firstSourceDetail: text('first_source_detail'),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'restrict' }),
    notes: text('notes'),
    lastActivityOn: date('last_activity_on').notNull(),
    anonymizedAt: timestamp('anonymized_at', { withTimezone: true }),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('clients_stage_idx').on(t.stage),
    index('clients_last_activity_idx').on(t.lastActivityOn),
  ],
);

export const clientContacts = pgTable(
  'client_contacts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    roleTitle: text('role_title'),
    email: text('email'),
    whatsappDigits: text('whatsapp_digits'),
    isPrimary: boolean('is_primary').notNull().default(false),
    isBilling: boolean('is_billing').notNull().default(false),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('client_contacts_client_idx').on(t.clientId),
    uniqueIndex('client_contacts_primary_uidx').on(t.clientId).where(sql`${t.isPrimary}`),
    index('client_contacts_whatsapp_digits_idx').on(t.whatsappDigits),
    index('client_contacts_email_idx').on(sql`lower(${t.email})`),
  ],
);

export const leads = pgTable(
  'leads',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    source: text('source').$type<LeadSource>().notNull(),
    sourceDetail: text('source_detail'),
    units: text('units').array().$type<UnitSlug[]>().notNull().default([]),
    stage: text('stage').$type<LeadStage>().notNull().default('baru'),
    /** The furthest open stage it ever had. It never goes back, also when the lead is lost. */
    reachedStage: text('reached_stage').$type<OpenLeadStage>().notNull().default('baru'),
    receivedOn: date('received_on').notNull(),
    nextAction: text('next_action'),
    nextActionOn: date('next_action_on'),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'restrict' }),
    /** Never null while the stage is `kalah`. */
    lostReason: text('lost_reason'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('leads_client_idx').on(t.clientId),
    index('leads_stage_next_action_idx').on(t.stage, t.nextActionOn),
  ],
);

export const leadActivities = pgTable(
  'lead_activities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'restrict' }),
    happenedOn: date('happened_on').notNull(),
    channel: text('channel').$type<LeadChannel>().notNull(),
    summary: text('summary').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('lead_activities_lead_idx').on(t.leadId, t.happenedOn.desc())],
);

/** Who holds access to what. Never a password: `vaultReference` only says where to find it. */
export const clientAccessRecords = pgTable(
  'client_access_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    serviceName: text('service_name').notNull(),
    accountHint: text('account_hint'),
    holderName: text('holder_name').notNull(),
    vaultReference: text('vault_reference'),
    grantedOn: date('granted_on').notNull(),
    revokedOn: date('revoked_on'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('client_access_records_client_idx').on(t.clientId)],
);

export const renewals = pgTable(
  'renewals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    /** Null means it belongs to colonyhub itself. */
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'restrict' }),
    kind: text('kind').$type<RenewalKind>().notNull(),
    name: text('name').notNull(),
    vendor: text('vendor'),
    expiresOn: date('expires_on').notNull(),
    cost: bigint('cost', { mode: 'number' }),
    payer: text('payer').$type<RenewalPayer>().notNull(),
    autoRenew: boolean('auto_renew').notNull().default(false),
    remindDays: integer('remind_days').array().notNull().default([30, 14, 7]),
    status: text('status').$type<RenewalStatus>().notNull().default('aktif'),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('renewals_client_idx').on(t.clientId),
    index('renewals_status_expires_idx').on(t.status, t.expiresOn),
  ],
);

/** Proposals and client links (phase 3). The CHECK constraints are in 0007_proposals_reviews.sql. */
export const businessProfile = pgTable('business_profile', {
  /** Always 1: there is one row, made by the first save. */
  id: smallint('id').primaryKey().default(1),
  legalName: text('legal_name').notNull(),
  address: text('address').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  taxId: text('tax_id'),
  bankAccounts: jsonb('bank_accounts').$type<BankAccount[]>().notNull().default([]),
  documentFooter: jsonb('document_footer').$type<BusinessProfile['documentFooter']>().notNull(),
  revision: integer('revision').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Only `nextDocumentNumber` writes here. */
export const documentCounters = pgTable(
  'document_counters',
  {
    kind: text('kind').$type<'PRO' | 'INV'>().notNull(),
    year: integer('year').notNull(),
    lastNo: integer('last_no').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.year] })],
);

export const proposals = pgTable(
  'proposals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'restrict' }),
    /** Null until it is sent for the first time. */
    number: text('number'),
    title: text('title').notNull(),
    model: text('model').$type<Model>().notNull(),
    locale: text('locale').$type<ClientLocale>().notNull(),
    status: text('status').$type<ProposalStatus>().notNull().default('draft'),
    draftJson: proposalContent('draft_json').notNull(),
    /** The `versionNo` that was sent last, 0 before the first time. */
    currentVersion: integer('current_version').notNull().default(0),
    validUntil: date('valid_until'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('proposals_number_uidx').on(t.number),
    index('proposals_client_idx').on(t.clientId),
    index('proposals_lead_idx').on(t.leadId),
    index('proposals_status_valid_until_idx').on(t.status, t.validUntil),
  ],
);

/** What a client was sent. A trigger refuses every UPDATE and DELETE, so a change is a new version. */
export const proposalVersions = pgTable(
  'proposal_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    proposalId: uuid('proposal_id')
      .notNull()
      .references(() => proposals.id, { onDelete: 'restrict' }),
    versionNo: integer('version_no').notNull(),
    contentJson: proposalContent('content_json').notNull(),
    contentHash: text('content_hash').notNull(),
    onceTotal: bigint('once_total', { mode: 'number' }).notNull(),
    monthlyTotal: bigint('monthly_total', { mode: 'number' }).notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull(),
    sentBy: uuid('sent_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('proposal_versions_number_uidx').on(t.proposalId, t.versionNo)],
);

/** Opens one document for a client, without an account. */
export const reviewLinks = pgTable(
  'review_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kind: text('kind').$type<ReviewKind>().notNull(),
    /** The record that is decided on. For `content` it is the client. */
    targetId: uuid('target_id').notNull(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    locale: text('locale').$type<ClientLocale>().notNull(),
    /** SHA-256 in hex. The token itself is never stored. */
    tokenHash: text('token_hash').notNull(),
    snapshotJson: jsonb('snapshot_json').notNull(),
    snapshotHash: text('snapshot_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /** Null together with `revokeReason`. */
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokeReason: text('revoke_reason').$type<ReviewRevokeReason>(),
    firstOpenedAt: timestamp('first_opened_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('review_links_token_hash_uidx').on(t.tokenHash),
    index('review_links_target_idx').on(t.kind, t.targetId),
    index('review_links_client_idx').on(t.clientId),
  ],
);

export const reviewDecisions = pgTable(
  'review_decisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    linkId: uuid('link_id')
      .notNull()
      .references(() => reviewLinks.id, { onDelete: 'restrict' }),
    itemRef: text('item_ref').notNull().default('utama'),
    decision: text('decision').$type<ReviewDecision>().notNull(),
    note: text('note'),
    payloadJson: jsonb('payload_json'),
    /** Personal data. It is stored here only, never in the audit. */
    decidedByName: text('decided_by_name').notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('review_decisions_item_uidx').on(t.linkId, t.itemRef)],
);

/**
 * Projects and team (phase 4). The CHECK constraints are in 0008_projects_team.sql. `defaultRate`,
 * `rateUnit` and the `amount` of a milestone are for people with `finance:view`: see money-access.ts.
 */
export const teamMembers = pgTable(
  'team_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    kind: text('kind').$type<TeamKind>().notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'restrict' }),
    units: text('units').array().$type<UnitSlug[]>().notNull().default([]),
    maxActive: integer('max_active').notNull().default(5),
    /** Never without `rateUnit`. */
    defaultRate: bigint('default_rate', { mode: 'number' }),
    rateUnit: text('rate_unit').$type<RateUnit>(),
    email: text('email'),
    whatsappDigits: text('whatsapp_digits'),
    status: text('status').$type<TeamStatus>().notNull().default('aktif'),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('team_members_user_uidx').on(t.userId)],
);

/** The work for a client. The table `projects` is the public portfolio. */
export const clientProjects = pgTable(
  'client_projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'restrict' }),
    /** The version that the client approved. Null for a project that was made by hand. */
    proposalVersionId: uuid('proposal_version_id').references(() => proposalVersions.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    model: text('model').$type<Model>().notNull(),
    units: text('units').array().$type<UnitSlug[]>().notNull(),
    stage: text('stage').$type<ProjectStage>().notNull(),
    status: text('status').$type<ProjectStatus>().notNull().default('berjalan'),
    leadMemberId: uuid('lead_member_id').references(() => teamMembers.id, { onDelete: 'restrict' }),
    startOn: date('start_on').notNull(),
    dueOn: date('due_on'),
    /** Set when, and only when, the status is `selesai` or `batal`. */
    closedOn: date('closed_on'),
    /** Set when, and only when, the status is `batal`. */
    cancelReason: text('cancel_reason'),
    notes: text('notes'),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('client_projects_proposal_version_uidx').on(t.proposalVersionId),
    index('client_projects_status_stage_idx').on(t.status, t.stage),
    index('client_projects_client_idx').on(t.clientId),
  ],
);

export const projectDeliverables = pgTable(
  'project_deliverables',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => clientProjects.id, { onDelete: 'restrict' }),
    unit: text('unit').$type<UnitSlug>(),
    title: text('title').notNull(),
    status: text('status').$type<DeliverableStatus>().notNull().default('belum'),
    assigneeId: uuid('assignee_id').references(() => teamMembers.id, { onDelete: 'restrict' }),
    dueOn: date('due_on'),
    linkUrl: text('link_url'),
    sort: integer('sort').notNull(),
    /** The id of its row in the scope of the approved proposal. */
    sourceScopeId: uuid('source_scope_id'),
    /** What the client asked for when it did not approve. */
    clientNote: text('client_note'),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('project_deliverables_assignee_status_idx').on(t.assigneeId, t.status),
    index('project_deliverables_project_sort_idx').on(t.projectId, t.sort),
  ],
);

/** Steps of the work and moments to bill. */
export const projectMilestones = pgTable(
  'project_milestones',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => clientProjects.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    dueOn: date('due_on'),
    amount: bigint('amount', { mode: 'number' }),
    /** With `tanggal` there is always a `dueOn`. */
    billWhen: text('bill_when').$type<BillWhen>().notNull().default('selesai'),
    status: text('status').$type<MilestoneStatus>().notNull().default('belum'),
    completedOn: date('completed_on'),
    sort: integer('sort').notNull(),
    /**
     * The ids of the step and of the installment in the approved proposal that it comes from. Both are
     * null for one that was added by hand.
     */
    sourceMilestoneId: uuid('source_milestone_id'),
    sourceInstallmentId: uuid('source_installment_id'),
    /** The draft or issued invoice that bills it now (phase 5). Null again once that one is cancelled. */
    invoiceId: uuid('invoice_id').references((): AnyPgColumn => invoices.id, { onDelete: 'restrict' }),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('project_milestones_project_sort_idx').on(t.projectId, t.sort),
    index('project_milestones_invoice_idx').on(t.invoiceId),
  ],
);

/** When the client is asked to look at the work. */
export const projectReviewPoints = pgTable(
  'project_review_points',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => clientProjects.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    plannedOn: date('planned_on').notNull(),
    doneOn: date('done_on'),
    reviewLinkId: uuid('review_link_id').references(() => reviewLinks.id, { onDelete: 'restrict' }),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('project_review_points_project_planned_idx').on(t.projectId, t.plannedOn)],
);

export const projectLinks = pgTable(
  'project_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => clientProjects.id, { onDelete: 'restrict' }),
    label: text('label').notNull(),
    url: text('url').notNull(),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('project_links_project_idx').on(t.projectId)],
);

/** One month of a project that continues. */
export const projectCycles = pgTable(
  'project_cycles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => clientProjects.id, { onDelete: 'restrict' }),
    period: text('period').$type<Period>().notNull(),
    /** Empty until someone has decided on it: the first month of Grow is made by the approval. */
    focus: text('focus').notNull(),
    status: text('status').$type<CycleStatus>().notNull().default('berjalan'),
    summary: text('summary'),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('project_cycles_period_uidx').on(t.projectId, t.period)],
);

/**
 * Finance (phase 5). The CHECK constraints are in 0009_finance.sql. No total of a report is stored: they
 * all come from these rows.
 */
export const retainers = pgTable(
  'retainers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id').references(() => clientProjects.id, { onDelete: 'restrict' }),
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'restrict' }),
    proposalVersionId: uuid('proposal_version_id').references(() => proposalVersions.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    model: text('model').$type<Model>(),
    linesJson: jsonb('lines_json').$type<InvoiceLineInput[]>().notNull(),
    issueDay: integer('issue_day').notNull(),
    dueInDays: integer('due_in_days').notNull().default(14),
    startsOn: date('starts_on'),
    /** Null goes on until someone stops it. */
    endsOn: date('ends_on'),
    /** The month that is billed next. Never null while it is active. */
    nextPeriod: text('next_period').$type<Period>(),
    status: text('status').$type<RetainerStatus>().notNull().default('menunggu'),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('retainers_proposal_version_uidx').on(t.proposalVersionId),
    index('retainers_client_idx').on(t.clientId),
    index('retainers_status_next_period_idx').on(t.status, t.nextPeriod),
  ],
);

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    /** Given when it is issued. A cancelled one keeps it. */
    number: text('number'),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id').references(() => clientProjects.id, { onDelete: 'restrict' }),
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'restrict' }),
    retainerId: uuid('retainer_id').references(() => retainers.id, { onDelete: 'restrict' }),
    retainerPeriod: text('retainer_period').$type<Period>(),
    /** What it was made for, also after it is cancelled. That milestone can be gone by then. */
    sourceMilestoneId: uuid('source_milestone_id'),
    kind: text('kind').$type<InvoiceKind>().notNull().default('lainnya'),
    model: text('model').$type<Model>(),
    locale: text('locale').$type<ClientLocale>().notNull(),
    status: text('status').$type<InvoiceStatus>().notNull().default('draft'),
    /** On a draft these two are only a suggestion. */
    issueOn: date('issue_on'),
    dueOn: date('due_on'),
    billingSnapshot: jsonb('billing_snapshot').$type<InvoiceBillingSnapshot>(),
    serviceTotal: bigint('service_total', { mode: 'number' }).notNull(),
    passthroughTotal: bigint('passthrough_total', { mode: 'number' }).notNull(),
    total: bigint('total', { mode: 'number' }).notNull(),
    notes: text('notes'),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    voidReason: text('void_reason'),
    writtenOffAmount: bigint('written_off_amount', { mode: 'number' }).notNull().default(0),
    writtenOffOn: date('written_off_on'),
    writeOffReason: text('write_off_reason'),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('invoices_number_uidx').on(t.number),
    uniqueIndex('invoices_retainer_period_uidx').on(t.retainerId, t.retainerPeriod).where(sql`(${t.status} <> 'batal'::text)`),
    uniqueIndex('invoices_source_milestone_uidx').on(t.sourceMilestoneId).where(sql`(${t.status} <> 'batal'::text)`),
    index('invoices_status_due_idx').on(t.status, t.dueOn),
    index('invoices_client_idx').on(t.clientId),
    index('invoices_project_idx').on(t.projectId),
  ],
);

export const invoiceLines = pgTable(
  'invoice_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'restrict' }),
    sort: integer('sort').notNull(),
    kind: text('kind').$type<LineKind>().notNull(),
    /** Never null for `jasa`. */
    unit: text('unit').$type<UnitSlug>(),
    description: text('description').notNull(),
    quantity: integer('quantity').notNull(),
    unitPrice: bigint('unit_price', { mode: 'number' }).notNull(),
    discount: bigint('discount', { mode: 'number' }).notNull().default(0),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('invoice_lines_invoice_sort_idx').on(t.invoiceId, t.sort)],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'restrict' }),
    receivedOn: date('received_on').notNull(),
    cashAmount: bigint('cash_amount', { mode: 'number' }).notNull(),
    /** Tax that the client kept back. It settles the invoice, but it is no income. */
    withheldAmount: bigint('withheld_amount', { mode: 'number' }).notNull().default(0),
    method: text('method').$type<PaymentMethod>().notNull(),
    reference: text('reference'),
    proofFileId: uuid('proof_file_id').references(() => storedFiles.id, { onDelete: 'restrict' }),
    status: text('status').$type<MoneyStatus>().notNull().default('sah'),
    voidReason: text('void_reason'),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('payments_received_on_idx').on(t.receivedOn), index('payments_invoice_idx').on(t.invoiceId)],
);

/** How a payment was split over the lines. Every report on income adds these up. */
export const paymentAllocations = pgTable(
  'payment_allocations',
  {
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    invoiceLineId: uuid('invoice_line_id')
      .notNull()
      .references(() => invoiceLines.id, { onDelete: 'restrict' }),
    cashAmount: bigint('cash_amount', { mode: 'number' }).notNull(),
    withheldAmount: bigint('withheld_amount', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.paymentId, t.invoiceLineId] }),
    index('payment_allocations_line_idx').on(t.invoiceLineId),
  ],
);

export const expenseCategories = pgTable('expense_categories', {
  key: text('key').primaryKey(),
  label: text('label').notNull(),
  sort: integer('sort').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    spentOn: date('spent_on').notNull(),
    categoryKey: text('category_key')
      .notNull()
      .references(() => expenseCategories.key, { onDelete: 'restrict' }),
    description: text('description').notNull(),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    /** With `titipan` there is always a client: it is that client's money. */
    fund: text('fund').$type<ExpenseFund>().notNull(),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id').references(() => clientProjects.id, { onDelete: 'restrict' }),
    teamMemberId: uuid('team_member_id').references(() => teamMembers.id, { onDelete: 'restrict' }),
    vendor: text('vendor'),
    proofFileId: uuid('proof_file_id').references(() => storedFiles.id, { onDelete: 'restrict' }),
    proofUrl: text('proof_url'),
    status: text('status').$type<MoneyStatus>().notNull().default('sah'),
    voidReason: text('void_reason'),
    /** The cancelled expense that this one corrects. */
    replacesId: uuid('replaces_id').references((): AnyPgColumn => expenses.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('expenses_spent_on_idx').on(t.spentOn),
    index('expenses_client_idx').on(t.clientId),
    index('expenses_project_idx').on(t.projectId),
    uniqueIndex('expenses_replaces_uidx').on(t.replacesId),
  ],
);

/** The morning email (phase 8), one row per person per day. `mengirim` is written before it is sent. */
export const dailyDigests = pgTable(
  'daily_digests',
  {
    digestOn: date('digest_on').notNull(),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: text('status').$type<'mengirim' | 'terkirim' | 'gagal' | 'kosong'>().notNull(),
    attempts: integer('attempts').notNull().default(1),
    /** What the email service calls it. */
    providerId: text('provider_id'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.digestOn, t.recipientId] })],
);

/** Planned content for the channels of a client. */
export const contentItems = pgTable(
  'content_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id').references(() => clientProjects.id, { onDelete: 'restrict' }),
    channel: text('channel').$type<ContentChannel>().notNull(),
    format: text('format').$type<ContentFormat>().notNull(),
    title: text('title').notNull(),
    brief: text('brief'),
    caption: text('caption'),
    assetUrl: text('asset_url'),
    status: text('status').$type<ContentStatus>().notNull().default('ide'),
    plannedOn: date('planned_on'),
    /** In Jakarta time, as HH:MM. */
    plannedTime: text('planned_time'),
    publishedUrl: text('published_url'),
    /** What the client asked for when it did not approve. */
    clientNote: text('client_note'),
    assigneeId: uuid('assignee_id').references(() => teamMembers.id, { onDelete: 'restrict' }),
    /** Rises when something the client approves changes, so an answer to the old text no longer counts. */
    reviewRevision: integer('review_revision').notNull().default(1),
    /** The latest link this was sent with. An answer through an earlier one no longer counts. */
    reviewLinkId: uuid('review_link_id').references(() => reviewLinks.id, { onDelete: 'restrict' }),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('content_items_client_planned_idx').on(t.clientId, t.plannedOn),
    index('content_items_status_planned_idx').on(t.status, t.plannedOn),
  ],
);

/** Creators. Email, number and notes only leave the server for `kol:view`: see kol.ts. */
export const kols = pgTable('kols', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  platforms: jsonb('platforms').$type<PlatformAccount[]>().notNull().default([]),
  niches: text('niches').array().notNull().default([]),
  city: text('city'),
  email: text('email'),
  whatsappDigits: text('whatsapp_digits'),
  rates: jsonb('rates').$type<KolRate[]>().notNull().default([]),
  notes: text('notes'),
  status: text('status').$type<KolStatus>().notNull().default('aktif'),
  anonymizedAt: timestamp('anonymized_at', { withTimezone: true }),
  revision: integer('revision').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const kolCampaigns = pgTable(
  'kol_campaigns',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id').references(() => clientProjects.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    brief: text('brief').notNull().default(''),
    startsOn: date('starts_on'),
    endsOn: date('ends_on'),
    budget: bigint('budget', { mode: 'number' }),
    fund: text('fund').$type<CampaignFund>().notNull(),
    status: text('status').$type<CampaignStatus>().notNull().default('rencana'),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('kol_campaigns_client_idx').on(t.clientId)],
);

/** The work of one creator in a campaign. */
export const kolPlacements = pgTable(
  'kol_placements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => kolCampaigns.id, { onDelete: 'restrict' }),
    kolId: uuid('kol_id')
      .notNull()
      .references(() => kols.id, { onDelete: 'restrict' }),
    deliverable: text('deliverable').notNull(),
    /** Null only while it is offered or when it was cancelled. */
    agreedFee: bigint('agreed_fee', { mode: 'number' }),
    status: text('status').$type<PlacementStatus>().notNull().default('ditawarkan'),
    dueOn: date('due_on'),
    postUrl: text('post_url'),
    results: jsonb('results').$type<PlacementResult[]>().notNull().default([]),
    /** The expense that paid the fee. Set when, and only when, the status is `dibayar`. */
    expenseId: uuid('expense_id').references(() => expenses.id, { onDelete: 'restrict' }),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('kol_placements_campaign_idx').on(t.campaignId),
    index('kol_placements_kol_idx').on(t.kolId),
    uniqueIndex('kol_placements_expense_uidx').on(t.expenseId),
  ],
);
export * from './schema-showcase';
