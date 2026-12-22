import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Postgres schema for Colony Command Center & Public Site (Phase 03).
 * Compatible with Neon, Vercel Postgres, Supabase, and standard PostgreSQL.
 */
export const localeEnum = pgEnum('locale', ['en', 'id']);
export const publishStatusEnum = pgEnum('publish_status', [
  'draft',
  'review',
  'published',
  'archived',
]);
export const projectKindEnum = pgEnum('project_kind', ['client', 'internal', 'concept']);
export const userRoleEnum = pgEnum('user_role', ['admin', 'editor', 'reviewer']);
export const inquiryStatusEnum = pgEnum('inquiry_status', [
  'new',
  'contacted',
  'qualified',
  'archived',
]);

export const roles = pgTable('roles', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  isSystem: boolean('is_system').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const roleMenuPermissions = pgTable(
  'role_menu_permissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    menuKey: text('menu_key').notNull(),
    canView: boolean('can_view').notNull().default(false),
    canCreate: boolean('can_create').notNull().default(false),
    canEdit: boolean('can_edit').notNull().default(false),
    canPublish: boolean('can_publish').notNull().default(false),
    canDelete: boolean('can_delete').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('role_menu_permissions_role_menu_uidx').on(table.roleId, table.menuKey),
  ],
);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name').notNull(),
  role: userRoleEnum('role').notNull().default('editor'),
  roleId: uuid('role_id').references(() => roles.id, { onDelete: 'set null' }),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  status: text('status').$type<'active' | 'disabled'>().notNull().default('active'),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    deviceLabel: text('device_label'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('sessions_user_id_idx').on(t.userId)],
);

/** Fixed-window counters shared by every server instance. */
export const rateLimits = pgTable(
  'rate_limits',
  {
    bucket: text('bucket').notNull(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    hits: integer('hits').notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.bucket, t.windowStart] })],
);

export const authors = pgTable('authors', {
  id: uuid('id').defaultRandom().primaryKey(),
  displayName: text('display_name').notNull(),
  role: text('role'),
  bio: text('bio'),
  avatarJson: jsonb('avatar_json'),
  consentApproved: boolean('consent_approved').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const categories = pgTable('categories', {
  slug: text('slug').primaryKey(),
  nameEn: text('name_en').notNull(),
  nameId: text('name_id').notNull(),
  descriptionEn: text('description_en'),
  descriptionId: text('description_id'),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const articles = pgTable(
  'articles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    locale: localeEnum('locale').notNull(),
    translationGroupId: uuid('translation_group_id').notNull(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    dek: text('dek').notNull(),
    status: publishStatusEnum('status').notNull().default('draft'),
    categorySlug: text('category_slug')
      .notNull()
      .references(() => categories.slug),
    seriesKey: text('series_key').notNull().default('insights-default'),
    revision: integer('revision').notNull().default(1),
    publishedSnapshotId: uuid('published_snapshot_id'),
    scheduledSnapshotId: uuid('scheduled_snapshot_id'),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
    tagSlugs: jsonb('tag_slugs').$type<string[]>(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => authors.id),
    reviewerId: uuid('reviewer_id').references(() => authors.id),
    heroImageJson: jsonb('hero_image_json'),
    contentJson: jsonb('content_json').notNull(),
    referencesJson: jsonb('references_json'),
    relatedServices: jsonb('related_services').$type<string[]>(),
    relatedProjects: jsonb('related_projects').$type<string[]>(),
    featured: boolean('featured').notNull().default(false),
    seoJson: jsonb('seo_json'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('articles_locale_slug_uidx').on(table.locale, table.slug)],
);

export const articleSlugRedirects = pgTable(
  'article_slug_redirects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    locale: localeEnum('locale').notNull(),
    oldSlug: text('old_slug').notNull(),
    articleId: uuid('article_id')
      .notNull()
      .references(() => articles.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('article_slug_redirects_locale_old_slug_uidx').on(table.locale, table.oldSlug),
  ],
);

export const projects = pgTable('projects', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  status: publishStatusEnum('status').notNull().default('draft'),
  kind: projectKindEnum('kind').notNull().default('client'),
  clientName: text('client_name'),
  year: integer('year'),
  summary: text('summary').notNull(),
  heroImageJson: jsonb('hero_image_json'),
  serviceSlugs: jsonb('service_slugs').$type<string[]>(),
  bodyJson: jsonb('body_json'),
  permissionsApproved: boolean('permissions_approved').notNull().default(false),
  featured: boolean('featured').notNull().default(false),
  seoJson: jsonb('seo_json'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const inquiries = pgTable('inquiries', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  description: text('description').notNull(),
  services: jsonb('services').$type<string[]>(),
  company: text('company'),
  budgetRange: text('budget_range'),
  timeline: text('timeline'),
  locale: localeEnum('locale').notNull().default('en'),
  consent: boolean('consent').notNull().default(false),
  status: inquiryStatusEnum('status').notNull().default('new'),
  internalNotes: text('internal_notes'),
  idempotencyKey: text('idempotency_key').unique(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).defaultNow().notNull(),
});

export const siteSettings = pgTable('site_settings', {
  key: text('key').primaryKey(),
  valueJson: jsonb('value_json').notNull(),
  updatedBy: text('updated_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Public site settings (implementation plan 05). The draft and the published pointer live in
 * `site_settings` under the `public-site:v1` key; every publish or restore writes an immutable
 * snapshot here. Only the published snapshot is read by the public site.
 */
export const siteSettingsVersions = pgTable(
  'site_settings_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    namespace: text('namespace').notNull(),
    versionNo: integer('version_no').notNull(),
    overridesJson: jsonb('overrides_json').notNull(),
    kind: text('kind').notNull(),
    restoredFrom: uuid('restored_from'),
    actorId: text('actor_id').notNull(),
    operationId: text('operation_id').notNull(),
    syncStatus: text('sync_status').notNull().default('pending'),
    syncAttempts: integer('sync_attempts').notNull().default(0),
    lastSyncError: text('last_sync_error'),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('site_settings_versions_ns_no_uq').on(t.namespace, t.versionNo),
    uniqueIndex('site_settings_versions_ns_op_uq').on(t.namespace, t.operationId),
  ],
);

export const siteSettingsAudit = pgTable('site_settings_audit', {
  id: uuid('id').defaultRandom().primaryKey(),
  namespace: text('namespace').notNull(),
  actorId: text('actor_id').notNull(),
  action: text('action').notNull(),
  result: text('result').notNull(),
  fieldsJson: jsonb('fields_json').$type<string[]>(),
  versionId: uuid('version_id'),
  revision: integer('revision'),
  correlationId: text('correlation_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Editorial scheduling, series covers, immutable article snapshots, and revalidation outbox (Track 06).
 */
export const articleSnapshots = pgTable('article_snapshots', {
  id: uuid('id').defaultRandom().primaryKey(),
  articleId: uuid('article_id')
    .notNull()
    .references(() => articles.id, { onDelete: 'cascade' }),
  revision: integer('revision').notNull(),
  kind: text('kind').notNull(),
  locale: localeEnum('locale').notNull(),
  translationGroupId: uuid('translation_group_id').notNull(),
  slug: text('slug').notNull(),
  title: text('title').notNull(),
  dek: text('dek').notNull(),
  categorySlug: text('category_slug').notNull(),
  seriesKey: text('series_key').notNull().default('insights-default'),
  coverKey: text('cover_key').notNull().default('insights-default:v1'),
  tagSlugs: jsonb('tag_slugs').$type<string[]>(),
  authorId: uuid('author_id').notNull(),
  authorName: text('author_name').notNull(),
  authorRole: text('author_role').notNull(),
  reviewerId: uuid('reviewer_id'),
  blocksJson: jsonb('blocks_json').notNull(),
  referencesJson: jsonb('references_json'),
  relatedServices: jsonb('related_services').$type<string[]>(),
  featured: boolean('featured').notNull().default(false),
  seoJson: jsonb('seo_json'),
  actorId: text('actor_id').notNull(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const articleScheduleJobs = pgTable('article_schedule_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  articleId: uuid('article_id')
    .notNull()
    .references(() => articles.id, { onDelete: 'cascade' }),
  snapshotId: uuid('snapshot_id')
    .notNull()
    .references(() => articleSnapshots.id, { onDelete: 'cascade' }),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
  status: text('status').notNull().default('pending'),
  actorId: text('actor_id').notNull(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const articleRevalidationQueue = pgTable('article_revalidation_queue', {
  id: uuid('id').defaultRandom().primaryKey(),
  articleId: uuid('article_id')
    .notNull()
    .references(() => articles.id, { onDelete: 'cascade' }),
  operationKey: text('operation_key').notNull().unique(),
  pathsJson: jsonb('paths_json').$type<string[]>().notNull(),
  status: text('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
});

/**
 * Business Command Center foundation (Track 07).
 */
export const businessOperations = pgTable('business_operations', {
  operationId: text('operation_id').primaryKey(),
  actorId: uuid('actor_id').references(() => users.id, { onDelete: 'restrict' }),
  kind: text('kind').notNull(),
  entityId: uuid('entity_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Append-only: who did what to which record. `fields` holds field names, never their values. */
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
