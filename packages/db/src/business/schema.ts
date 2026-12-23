import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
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
} from 'drizzle-orm/pg-core';
import type {
  BankAccount,
  BusinessProfile,
  ClientKind,
  ClientLocale,
  ClientStage,
  LeadChannel,
  LeadSource,
  LeadStage,
  Model,
  OpenLeadStage,
  RenewalKind,
  RenewalPayer,
  RenewalStatus,
  UnitSlug,
} from '@colonyhub/content/business';
import { users } from '../schema';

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
    status: text('status')
      .$type<'draft' | 'terkirim' | 'disetujui' | 'ditolak' | 'revisi' | 'kedaluwarsa' | 'dibatalkan'>()
      .notNull()
      .default('draft'),
    draftJson: jsonb('draft_json').notNull(),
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
    contentJson: jsonb('content_json').notNull(),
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
    kind: text('kind')
      .$type<'proposal' | 'deliverable' | 'content' | 'report' | 'portfolio' | 'testimonial'>()
      .notNull(),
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
    revokeReason: text('revoke_reason').$type<'manual' | 'diganti'>(),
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
    decision: text('decision').$type<'setuju' | 'revisi' | 'tolak'>().notNull(),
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
