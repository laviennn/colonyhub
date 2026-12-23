import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type {
  ClientLocale,
  Period,
  ReportContent,
  ReportStatus,
  TestimonialStatus,
  UnitSlug,
} from '@colonyhub/content/business';
import { clientProjects, clients, reviewLinks } from './schema';

/**
 * Reports and testimonials (phase 7). The CHECK constraints are in 0011_reports_showcase.sql. The
 * portfolio itself is the table `projects` of the public site, in ../schema.ts.
 */
export const clientReports = pgTable(
  'client_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => clientProjects.id, { onDelete: 'restrict' }),
    period: text('period').$type<Period>().notNull(),
    locale: text('locale').$type<ClientLocale>().notNull(),
    status: text('status').$type<ReportStatus>().notNull().default('draft'),
    contentJson: jsonb('content_json').$type<ReportContent>().notNull(),
    sharedAt: timestamp('shared_at', { withTimezone: true }),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('client_reports_project_period_uidx').on(t.projectId, t.period),
    index('client_reports_client_idx').on(t.clientId),
  ],
);

export const testimonials = pgTable(
  'testimonials',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    clientProjectId: uuid('client_project_id').references(() => clientProjects.id, { onDelete: 'restrict' }),
    reviewLinkId: uuid('review_link_id').references(() => reviewLinks.id, { onDelete: 'restrict' }),
    /** The language of the quote. */
    locale: text('locale').$type<ClientLocale>().notNull(),
    /** Only an answer of the client writes this. */
    quote: text('quote'),
    translation: text('translation'),
    personName: text('person_name'),
    personRole: text('person_role'),
    units: text('units').array().$type<UnitSlug[]>().notNull().default([]),
    status: text('status').$type<TestimonialStatus>().notNull().default('diminta'),
    consentAt: timestamp('consent_at', { withTimezone: true }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    withdrawReason: text('withdraw_reason'),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('testimonials_client_idx').on(t.clientId),
    index('testimonials_client_project_idx').on(t.clientProjectId),
    index('testimonials_status_idx').on(t.status),
  ],
);

export type PublicSyncReason = 'portofolio' | 'testimoni' | 'anonimkan';

export const publicSyncJobs = pgTable(
  'public_sync_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reason: text('reason').$type<PublicSyncReason>().notNull(),
    status: text('status').$type<'menunggu' | 'terkirim' | 'gagal'>().notNull().default('menunggu'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('public_sync_jobs_status_idx').on(t.status)],
);
