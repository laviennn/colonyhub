import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  ClientKind,
  ClientLocale,
  ClientStage,
  LeadChannel,
  LeadSource,
  LeadStage,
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
