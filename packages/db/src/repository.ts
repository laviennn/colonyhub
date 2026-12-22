import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, max, ne, or, sql } from 'drizzle-orm';
import {
  DEFAULT_COVER_KEY,
  DEFAULT_EDITORIAL_SERIES_KEY,
  INSIGHT_CATEGORIES,
  applySettingsPatch,
  diffResolvedSettings,
  isEditorialCoverKey,
  isEditorialSeriesKey,
  localePath,
  normalizeArticleTags,
  parseStoredOverrides,
  publicSettingsOverridesSchema,
  resolveCoverKeyForSeries,
  resolvePublicSettings,
  type EditorialCoverKey,
  type EditorialSeriesKey,
  type InsightCategorySlug,
  type Locale,
  type PublicSettingsOverrides,
  type PublicSettingsPatch,
  type RichTextBlock,
} from '@colonyhub/content';
import { hashPassword, hashToken, verifyPassword, type UserRole } from './auth';
import { getPostgresDb, hasDatabaseUrl } from './client';
import {
  ADMIN_MENUS,
  normalizePermissionsForMenus,
  type AdminMenuDefinition,
  type MenuPermissionFlags,
} from './menus';
import {
  articleRevalidationQueue,
  articleScheduleJobs,
  articleSlugRedirects,
  articleSnapshots,
  articles,
  authors,
  businessAudit,
  categories,
  inquiries,
  roleMenuPermissions,
  roles,
  sessions,
  siteSettings,
  siteSettingsAudit,
  siteSettingsVersions,
  users,
} from './schema';

export type PublishStatus = 'draft' | 'review' | 'published' | 'archived';
export type InquiryStatus = 'new' | 'contacted' | 'qualified' | 'archived';

export type RoleRecord = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: Record<string, MenuPermissionFlags>;
  createdAt: string;
  updatedAt: string;
};

export type UserStatus = 'active' | 'disabled';

export type UserRecord = {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  roleId: string;
  roleSlug: string;
  roleName: string;
  isSuperAdmin: boolean;
  permissions: Record<string, MenuPermissionFlags>;
  mfaEnabled: boolean;
  status: UserStatus;
  mustChangePassword: boolean;
  createdAt: string;
};

export type AuthorRecord = {
  id: string;
  displayName: string;
  role: string | null;
  bio: string | null;
  consentApproved: boolean;
};

export type CategoryRecord = {
  slug: string;
  nameEn: string;
  nameId: string;
  sortOrder: number;
};

export type CmsArticle = {
  id: string;
  locale: Locale;
  translationGroupId: string;
  slug: string;
  title: string;
  dek: string;
  status: PublishStatus;
  categorySlug: InsightCategorySlug;
  seriesKey: EditorialSeriesKey;
  coverKey: EditorialCoverKey;
  tags: string[];
  revision: number;
  publishedSnapshotId: string | null;
  scheduledSnapshotId: string | null;
  scheduledAt: string | null;
  authorId: string;
  authorName: string;
  authorRole: string;
  reviewerId: string | null;
  blocks: RichTextBlock[];
  references: { title: string; url: string }[];
  relatedServices: string[];
  featured: boolean;
  seo: { title?: string; description?: string };
  publishedAt: string | null;
  updatedAt: string;
  createdAt: string;
};

export type ArticleSnapshotKind = 'scheduled' | 'published';

export type ArticleSnapshotRecord = {
  id: string;
  articleId: string;
  revision: number;
  kind: ArticleSnapshotKind;
  locale: Locale;
  translationGroupId: string;
  slug: string;
  title: string;
  dek: string;
  categorySlug: InsightCategorySlug;
  seriesKey: EditorialSeriesKey;
  coverKey: EditorialCoverKey;
  tags: string[];
  authorId: string;
  authorName: string;
  authorRole: string;
  reviewerId: string | null;
  blocks: RichTextBlock[];
  references: { title: string; url: string }[];
  relatedServices: string[];
  featured: boolean;
  seo: { title?: string; description?: string };
  actorId: string;
  publishedAt: string | null;
  createdAt: string;
};

export type ArticleScheduleJobStatus = 'pending' | 'published' | 'cancelled' | 'superseded' | 'failed';

export type ArticleScheduleJobRecord = {
  id: string;
  articleId: string;
  snapshotId: string;
  scheduledAt: string;
  status: ArticleScheduleJobStatus;
  actorId: string;
  publishedAt: string | null;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ArticleRevalidationQueueRecord = {
  id: string;
  articleId: string;
  operationKey: string;
  paths: string[];
  status: 'pending' | 'sent' | 'failed';
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
};

export type RssArticleProjection = {
  articleId: string;
  locale: Locale;
  slug: string;
  title: string;
  dek: string;
  categorySlug: InsightCategorySlug;
  seriesKey: EditorialSeriesKey;
  coverKey: EditorialCoverKey;
  authorName: string;
  publishedAt: string;
};

export class RevisionConflictError extends Error {
  readonly code = 'REVISION_CONFLICT';
  readonly currentRevision: number;
  constructor(currentRevision: number) {
    super(`Revision conflict: current revision is ${currentRevision}. Reload latest state and retry.`);
    this.name = 'RevisionConflictError';
    this.currentRevision = currentRevision;
  }
}

export type InquiryRecord = {
  id: string;
  name: string;
  email: string;
  description: string;
  services: string[];
  company: string | null;
  budgetRange: string | null;
  timeline: string | null;
  locale: Locale;
  consent: boolean;
  status: InquiryStatus;
  internalNotes: string | null;
  idempotencyKey: string | null;
  submittedAt: string;
};

export type TrackingSettings = {
  enabled: boolean;
  ga4MeasurementId: string;
  gtmContainerId: string;
  metaPixelId: string;
  updatedAt: string;
};

type LocalUserRow = {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  role: UserRole;
  roleId?: string;
  mfaEnabled: boolean;
  createdAt: string;
  /** Absent in stores written before accounts could be disabled. */
  status?: UserStatus;
  mustChangePassword?: boolean;
  passwordChangedAt?: string | null;
  lastLoginAt?: string | null;
};

type LocalSessionRow = {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  createdAt?: string;
  lastSeenAt?: string | null;
  deviceLabel?: string | null;
};

type LocalStoreShape = {
  roles?: RoleRecord[];
  tracking?: TrackingSettings;
  publicSettings?: PublicSettingsPointer;
  publicSettingsVersions?: PublicSettingsVersionRecord[];
  publicSettingsAudit?: SettingsAuditRecord[];
  users: LocalUserRow[];
  sessions: LocalSessionRow[];
  rateLimits?: Array<{ bucket: string; windowStart: string; hits: number }>;
  authors: AuthorRecord[];
  categories: CategoryRecord[];
  articles: Array<
    Omit<
      CmsArticle,
      | 'authorName'
      | 'authorRole'
      | 'seriesKey'
      | 'coverKey'
      | 'tags'
      | 'revision'
      | 'publishedSnapshotId'
      | 'scheduledSnapshotId'
      | 'scheduledAt'
    > & {
      seriesKey?: EditorialSeriesKey;
      coverKey?: EditorialCoverKey;
      tags?: string[];
      revision?: number;
      publishedSnapshotId?: string | null;
      scheduledSnapshotId?: string | null;
      scheduledAt?: string | null;
    }
  >;
  articleSnapshots?: ArticleSnapshotRecord[];
  articleScheduleJobs?: ArticleScheduleJobRecord[];
  articleRevalidationQueue?: ArticleRevalidationQueueRecord[];
  slugRedirects: Array<{ id: string; locale: Locale; oldSlug: string; articleId: string }>;
  inquiries: InquiryRecord[];
};

const SYSTEM_SUPERADMIN_ROLE_ID = '00000000-0000-4000-8000-000000000101';
const DEFAULT_REVIEWER_ROLE_ID = '00000000-0000-4000-8000-000000000102';
const DEFAULT_EDITOR_ROLE_ID = '00000000-0000-4000-8000-000000000103';

function createDefaultRoles(now: string): RoleRecord[] {
  return [
    {
      id: SYSTEM_SUPERADMIN_ROLE_ID,
      slug: 'superadmin',
      name: 'Super Admin',
      description: 'Unrestricted access to all current and future menus, plus role management.',
      isSystem: true,
      permissions: normalizePermissionsForMenus(undefined, { isSuperAdmin: true }),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: DEFAULT_REVIEWER_ROLE_ID,
      slug: 'reviewer',
      name: 'Reviewer',
      description: 'Reviews & publishes Insights articles.',
      isSystem: false,
      permissions: normalizePermissionsForMenus(
        {
          overview: { view: true },
          insights: { view: true, create: true, edit: true, publish: true, delete: false },
          tracking: { view: false, edit: false },
          settings: { view: false, create: false, edit: false, delete: false },
        },
        { isSuperAdmin: false },
      ),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: DEFAULT_EDITOR_ROLE_ID,
      slug: 'editor',
      name: 'Editor',
      description: 'Drafts and submits Insights articles for editorial review.',
      isSystem: false,
      permissions: normalizePermissionsForMenus(
        {
          overview: { view: true },
          insights: { view: true, create: true, edit: true, publish: false, delete: false },
          tracking: { view: false, edit: false },
          settings: { view: false, create: false, edit: false, delete: false },
        },
        { isSuperAdmin: false },
      ),
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function legacyRoleToDefaultRoleId(role: UserRole): string {
  if (role === 'admin') return SYSTEM_SUPERADMIN_ROLE_ID;
  if (role === 'reviewer') return DEFAULT_REVIEWER_ROLE_ID;
  return DEFAULT_EDITOR_ROLE_ID;
}

function resolveLocalStorePath(): string {
  if (process.env.COLONYHUB_LOCAL_DB_PATH) {
    return process.env.COLONYHUB_LOCAL_DB_PATH;
  }
  let dir = process.cwd();
  for (let i = 0; i < 5; i++) {
    if (fs.existsSync(path.join(dir, 'pnpm-workspace.yaml'))) {
      return path.join(dir, '.colonyhub-local-data.json');
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.join(process.cwd(), '.colonyhub-local-data.json');
}

function createInitialLocalStore(): LocalStoreShape {
  const now = new Date().toISOString();
  const adminId = '00000000-0000-4000-8000-000000000001';
  const reviewerId = '00000000-0000-4000-8000-000000000002';
  const editorId = '00000000-0000-4000-8000-000000000003';
  const defaultAuthorId = '00000000-0000-4000-8000-000000000010';

  return {
    roles: createDefaultRoles(now),
    users: [
      {
        id: adminId,
        email: 'admin@colonyhub.local',
        passwordHash: hashPassword('colonyhub-admin-dev'),
        displayName: 'Colony Superadmin',
        role: 'admin',
        roleId: SYSTEM_SUPERADMIN_ROLE_ID,
        mfaEnabled: false,
        createdAt: now,
      },
      {
        id: reviewerId,
        email: 'reviewer@colonyhub.local',
        passwordHash: hashPassword('colonyhub-reviewer-dev'),
        displayName: 'Editorial Reviewer',
        role: 'reviewer',
        roleId: DEFAULT_REVIEWER_ROLE_ID,
        mfaEnabled: false,
        createdAt: now,
      },
      {
        id: editorId,
        email: 'editor@colonyhub.local',
        passwordHash: hashPassword('colonyhub-editor-dev'),
        displayName: 'Content Editor',
        role: 'editor',
        roleId: DEFAULT_EDITOR_ROLE_ID,
        mfaEnabled: false,
        createdAt: now,
      },
    ],
    sessions: [],
    authors: [
      {
        id: defaultAuthorId,
        displayName: 'colonyhub Editorial',
        role: 'Strategy & Build Units',
        bio: null,
        consentApproved: true,
      },
    ],
    categories: INSIGHT_CATEGORIES.map((c, idx) => ({
      slug: c.slug,
      nameEn: c.name.en,
      nameId: c.name.id,
      sortOrder: idx,
    })),
    articles: [],
    slugRedirects: [],
    inquiries: [],
  };
}

function ensureLocalRolesSynced(
  store: LocalStoreShape,
  menus: readonly AdminMenuDefinition[] = ADMIN_MENUS,
): { store: LocalStoreShape; mutated: boolean } {
  let mutated = false;
  const now = new Date().toISOString();

  if (!store.roles || store.roles.length === 0) {
    store.roles = createDefaultRoles(now);
    mutated = true;
  }

  // Ensure every role has normalized entries for EVERY menu in ADMIN_MENUS (auto-RBAC)
  for (const role of store.roles) {
    const isSuper = role.isSystem && role.slug === 'superadmin';
    const nextPerms = normalizePermissionsForMenus(role.permissions, { isSuperAdmin: isSuper }, menus);
    if (JSON.stringify(role.permissions) !== JSON.stringify(nextPerms)) {
      role.permissions = nextPerms;
      mutated = true;
    }
  }

  // Ensure every user has a valid roleId
  for (const user of store.users) {
    if (!user.roleId || !store.roles.some((r) => r.id === user.roleId)) {
      user.roleId = legacyRoleToDefaultRoleId(user.role);
      mutated = true;
    }
  }

  return { store, mutated };
}

/** @internal Shared with accounts.ts. */
export function readLocalStore(): LocalStoreShape {
  const filePath = resolveLocalStorePath();
  if (!fs.existsSync(filePath)) {
    const initial = createInitialLocalStore();
    writeLocalStore(initial);
    return initial;
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw) as LocalStoreShape;
  const { store, mutated } = ensureLocalRolesSynced(parsed);
  if (mutated) {
    writeLocalStore(store);
  }
  return store;
}

/** @internal Shared with accounts.ts. */
export function hydrateLocalUser(store: LocalStoreShape, u: LocalUserRow): UserRecord {
  const roleRow =
    store.roles?.find((r) => r.id === u.roleId) ??
    store.roles?.find((r) => r.id === legacyRoleToDefaultRoleId(u.role)) ??
    createDefaultRoles(u.createdAt)[2]!;
  const isSuperAdmin = roleRow.isSystem && roleRow.slug === 'superadmin';
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    role: u.role,
    roleId: roleRow.id,
    roleSlug: roleRow.slug,
    roleName: roleRow.name,
    isSuperAdmin,
    permissions: normalizePermissionsForMenus(roleRow.permissions, { isSuperAdmin }),
    mfaEnabled: u.mfaEnabled,
    status: u.status ?? 'active',
    mustChangePassword: u.mustChangePassword ?? false,
    createdAt: u.createdAt,
  };
}

/** @internal Shared with accounts.ts. */
export function writeLocalStore(data: LocalStoreShape): void {
  const filePath = resolveLocalStorePath();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function hydrateLocalArticle(
  store: LocalStoreShape,
  row: LocalStoreShape['articles'][number],
): CmsArticle {
  const author = store.authors.find((a) => a.id === row.authorId);
  const seriesKey: EditorialSeriesKey = isEditorialSeriesKey(row.seriesKey)
    ? row.seriesKey
    : DEFAULT_EDITORIAL_SERIES_KEY;
  const coverKey: EditorialCoverKey = isEditorialCoverKey(row.coverKey)
    ? row.coverKey
    : resolveCoverKeyForSeries(seriesKey);
  return {
    ...row,
    seriesKey,
    coverKey,
    tags: normalizeArticleTags(row.tags),
    revision: typeof row.revision === 'number' && row.revision >= 1 ? row.revision : 1,
    publishedSnapshotId: row.publishedSnapshotId ?? null,
    scheduledSnapshotId: row.scheduledSnapshotId ?? null,
    scheduledAt: row.scheduledAt ?? null,
    authorName: author?.displayName ?? 'colonyhub Editorial',
    authorRole: author?.role ?? 'Editorial',
  };
}

/** @internal Shared with accounts.ts. */
export async function hydratePostgresUser(u: typeof users.$inferSelect): Promise<UserRecord> {
  const allRoles = await listRoles();
  const matched =
    (u.roleId ? allRoles.find((r) => r.id === u.roleId) : undefined) ??
    allRoles.find((r) => r.slug === (u.role === 'admin' ? 'superadmin' : u.role)) ??
    allRoles[0]!;
  const isSuperAdmin = matched.isSystem && matched.slug === 'superadmin';
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    role: u.role,
    roleId: matched.id,
    roleSlug: matched.slug,
    roleName: matched.name,
    isSuperAdmin,
    permissions: normalizePermissionsForMenus(matched.permissions, { isSuperAdmin }),
    mfaEnabled: u.mfaEnabled,
    status: u.status,
    mustChangePassword: u.mustChangePassword,
    createdAt: u.createdAt.toISOString(),
  };
}

export async function listRoles(
  menus: readonly AdminMenuDefinition[] = ADMIN_MENUS,
): Promise<RoleRecord[]> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    let roleRows = await db.select().from(roles).orderBy(roles.createdAt);
    if (roleRows.length === 0) {
      const defaults = createDefaultRoles(new Date().toISOString());
      for (const r of defaults) {
        await db
          .insert(roles)
          .values({
            id: r.id,
            slug: r.slug,
            name: r.name,
            description: r.description,
            isSystem: r.isSystem,
          })
          .onConflictDoNothing();
        for (const menu of menus) {
          const flags = r.permissions[menu.key];
          await db
            .insert(roleMenuPermissions)
            .values({
              roleId: r.id,
              menuKey: menu.key,
              canView: Boolean(flags?.view),
              canCreate: Boolean(flags?.create),
              canEdit: Boolean(flags?.edit),
              canPublish: Boolean(flags?.publish),
              canDelete: Boolean(flags?.delete),
            })
            .onConflictDoNothing();
        }
      }
      roleRows = await db.select().from(roles).orderBy(roles.createdAt);
    }

    const permRows = await db.select().from(roleMenuPermissions);
    const byRole = new Map<string, Partial<Record<string, Partial<MenuPermissionFlags>>>>();
    for (const p of permRows) {
      const map = byRole.get(p.roleId) ?? {};
      map[p.menuKey] = {
        view: p.canView,
        create: p.canCreate,
        edit: p.canEdit,
        publish: p.canPublish,
        delete: p.canDelete,
      };
      byRole.set(p.roleId, map);
    }

    // Auto-sync any newly added menu in ADMIN_MENUS to role_menu_permissions (fail-closed for non-superadmin)
    const out: RoleRecord[] = [];
    for (const r of roleRows) {
      const isSuperAdmin = r.isSystem && r.slug === 'superadmin';
      const existingMap = byRole.get(r.id) ?? {};
      for (const menu of menus) {
        if (!existingMap[menu.key]) {
          const normalized = normalizePermissionsForMenus(undefined, { isSuperAdmin }, [menu])[menu.key]!;
          await db
            .insert(roleMenuPermissions)
            .values({
              roleId: r.id,
              menuKey: menu.key,
              canView: normalized.view,
              canCreate: normalized.create,
              canEdit: normalized.edit,
              canPublish: normalized.publish,
              canDelete: normalized.delete,
            })
            .onConflictDoNothing();
          existingMap[menu.key] = normalized;
        }
      }
      out.push({
        id: r.id,
        slug: r.slug,
        name: r.name,
        description: r.description,
        isSystem: r.isSystem,
        permissions: normalizePermissionsForMenus(existingMap, { isSuperAdmin }, menus),
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      });
    }
    return out;
  }

  const store = readLocalStore();
  const { store: synced, mutated } = ensureLocalRolesSynced(store, menus);
  if (mutated) writeLocalStore(synced);
  return synced.roles ?? [];
}

/** @internal Postgres rejects a malformed uuid with an error, where callers want "not found". */
export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

function slugifyRoleName(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export async function createRole(input: {
  name: string;
  slug?: string;
  description?: string | null;
  permissions?: Partial<Record<string, Partial<MenuPermissionFlags>>>;
}): Promise<RoleRecord> {
  const name = input.name.trim();
  const slug = slugifyRoleName(input.slug || name);
  if (!name || !slug) throw new Error('Role name is required.');
  if (slug === 'superadmin') throw new Error('The superadmin role slug is reserved.');

  const permissions = normalizePermissionsForMenus(input.permissions, { isSuperAdmin: false });
  const now = new Date();

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const id = crypto.randomUUID();
    await db.insert(roles).values({
      id,
      slug,
      name,
      description: input.description?.trim() || null,
      isSystem: false,
      createdAt: now,
      updatedAt: now,
    });
    for (const menu of ADMIN_MENUS) {
      const flags = permissions[menu.key]!;
      await db.insert(roleMenuPermissions).values({
        roleId: id,
        menuKey: menu.key,
        canView: flags.view,
        canCreate: flags.create,
        canEdit: flags.edit,
        canPublish: flags.publish,
        canDelete: flags.delete,
        updatedAt: now,
      });
    }
    const all = await listRoles();
    return all.find((r) => r.id === id)!;
  }

  const store = readLocalStore();
  if (store.roles!.some((r) => r.slug === slug)) {
    throw new Error(`Role "${slug}" already exists.`);
  }
  const created: RoleRecord = {
    id: crypto.randomUUID(),
    slug,
    name,
    description: input.description?.trim() || null,
    isSystem: false,
    permissions,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  store.roles!.push(created);
  writeLocalStore(store);
  return created;
}

export async function updateRole(
  roleId: string,
  input: {
    name?: string;
    description?: string | null;
    permissions?: Partial<Record<string, Partial<MenuPermissionFlags>>>;
  },
): Promise<RoleRecord | null> {
  const all = await listRoles();
  const existing = all.find((r) => r.id === roleId);
  if (!existing) return null;
  if (existing.isSystem && existing.slug === 'superadmin') {
    throw new Error('The system superadmin role cannot be restricted or modified.');
  }

  const nextName = input.name?.trim() || existing.name;
  const nextDesc =
    input.description === undefined ? existing.description : input.description?.trim() || null;
  const nextPerms = input.permissions
    ? normalizePermissionsForMenus(input.permissions, { isSuperAdmin: false })
    : existing.permissions;
  const now = new Date();

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    await db
      .update(roles)
      .set({ name: nextName, description: nextDesc, updatedAt: now })
      .where(eq(roles.id, roleId));
    for (const menu of ADMIN_MENUS) {
      const flags = nextPerms[menu.key]!;
      await db
        .insert(roleMenuPermissions)
        .values({
          roleId,
          menuKey: menu.key,
          canView: flags.view,
          canCreate: flags.create,
          canEdit: flags.edit,
          canPublish: flags.publish,
          canDelete: flags.delete,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [roleMenuPermissions.roleId, roleMenuPermissions.menuKey],
          set: {
            canView: flags.view,
            canCreate: flags.create,
            canEdit: flags.edit,
            canPublish: flags.publish,
            canDelete: flags.delete,
            updatedAt: now,
          },
        });
    }
    const refreshed = await listRoles();
    return refreshed.find((r) => r.id === roleId) ?? null;
  }

  const store = readLocalStore();
  const idx = store.roles!.findIndex((r) => r.id === roleId);
  if (idx < 0) return null;
  const updated: RoleRecord = {
    ...store.roles![idx]!,
    name: nextName,
    description: nextDesc,
    permissions: nextPerms,
    updatedAt: now.toISOString(),
  };
  store.roles![idx] = updated;
  writeLocalStore(store);
  return updated;
}

export async function deleteRole(roleId: string): Promise<boolean> {
  const all = await listRoles();
  const existing = all.find((r) => r.id === roleId);
  if (!existing) return false;
  if (existing.isSystem) {
    throw new Error('System roles cannot be deleted.');
  }

  const allUsers = await listUsers();
  if (allUsers.some((u) => u.roleId === roleId)) {
    throw new Error('Reassign users away from this role before deleting it.');
  }

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    await db.delete(roles).where(eq(roles.id, roleId));
    return true;
  }

  const store = readLocalStore();
  store.roles = store.roles!.filter((r) => r.id !== roleId);
  writeLocalStore(store);
  return true;
}

/** @internal The coarse role that code from before menu-based roles still reads. */
export function legacyRoleFor(roleSlug: string): UserRole {
  if (roleSlug === 'superadmin') return 'admin';
  return roleSlug === 'reviewer' ? 'reviewer' : 'editor';
}

/**
 * @internal Serialises every change that can remove a superadmin, then returns the active ones.
 * Without the lock, two superadmins could remove each other at the same moment.
 */
export async function lockActiveSuperadmins(tx: PgTx): Promise<string[]> {
  const [superadmin] = await tx
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.slug, 'superadmin'), eq(roles.isSystem, true)))
    .for('no key update');
  if (!superadmin) throw new Error('The superadmin role is missing.');
  const rows = await tx
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.status, 'active'),
        or(eq(users.roleId, superadmin.id), and(isNull(users.roleId), eq(users.role, 'admin'))),
      ),
    );
  return rows.map((row) => row.id);
}

/** @internal */
export function activeLocalSuperadmins(store: LocalStoreShape): string[] {
  return store.users
    .map((u) => hydrateLocalUser(store, u))
    .filter((u) => u.isSuperAdmin && u.status === 'active')
    .map((u) => u.id);
}

/** @internal Account changes in the audit table. Field names only: a password never gets here. */
export async function writeAccountAudit(
  tx: PgTx,
  entry: { actor: { id: string } | { email: string }; action: string; userId: string; fields: string[] },
): Promise<void> {
  const { actor } = entry;
  const [row] = await tx
    .select({ id: users.id, email: users.email })
    .from(users)
    .where('id' in actor ? eq(users.id, actor.id) : eq(users.email, actor.email));
  await tx.insert(businessAudit).values({
    actorId: row?.id ?? null,
    actorLabel: row?.email ?? ('email' in actor ? actor.email : actor.id),
    action: entry.action,
    entityType: 'user',
    entityId: entry.userId,
    fields: entry.fields,
    result: 'ok',
    correlationId: crypto.randomUUID(),
  });
}

export async function assignUserRole(
  userId: string,
  roleId: string,
  actorEmail = 'system',
): Promise<UserRecord | null> {
  const allRoles = await listRoles();
  const targetRole = allRoles.find((r) => r.id === roleId);
  if (!targetRole) throw new Error('Target role not found.');

  const staysSuperadmin = targetRole.isSystem && targetRole.slug === 'superadmin';
  const assertNotLast = (superadmins: string[]) => {
    if (!staysSuperadmin && superadmins.length <= 1 && superadmins.includes(userId)) {
      throw new Error('Cannot demote the last Super Admin account.');
    }
  };
  const role = legacyRoleFor(targetRole.slug);

  if (hasDatabaseUrl()) {
    if (!isUuid(userId)) return null;
    const updated = await getPostgresDb().transaction(async (tx) => {
      assertNotLast(await lockActiveSuperadmins(tx));
      const [row] = await tx
        .update(users)
        .set({ roleId: targetRole.id, role, updatedAt: new Date() })
        .where(eq(users.id, userId))
        .returning();
      if (row) {
        await writeAccountAudit(tx, {
          actor: { email: actorEmail },
          action: 'account.change_role',
          userId,
          fields: ['role_id'],
        });
      }
      return row;
    });
    return updated ? hydratePostgresUser(updated) : null;
  }

  const store = readLocalStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return null;
  assertNotLast(activeLocalSuperadmins(store));
  user.roleId = targetRole.id;
  user.role = role;
  writeLocalStore(store);
  return hydrateLocalUser(store, user);
}

// Unknown and disabled accounts are checked against this, so a sign-in takes as long for them.
let decoyHash: string | undefined;

function passwordMatches(
  password: string,
  account: { passwordHash: string; status?: UserStatus } | undefined,
): boolean {
  if (account && account.status !== 'disabled') return verifyPassword(password, account.passwordHash);
  verifyPassword(password, (decoyHash ??= hashPassword(crypto.randomUUID())));
  return false;
}

export async function authenticateUser(
  email: string,
  password: string,
): Promise<UserRecord | null> {
  const normalized = email.trim().toLowerCase();
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
    const u = rows[0];
    if (!passwordMatches(password, u) || !u) return null;
    return hydratePostgresUser(u);
  }

  const store = readLocalStore();
  const u = store.users.find((x) => x.email.toLowerCase() === normalized);
  if (!passwordMatches(password, u) || !u) return null;
  return hydrateLocalUser(store, u);
}

export async function createSession(
  userId: string,
  tokenHash: string,
  ttlDays = 7,
  deviceLabel: string | null = null,
): Promise<void> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);
  if (hasDatabaseUrl()) {
    await getPostgresDb().transaction(async (tx) => {
      await tx.insert(sessions).values({ userId, tokenHash, expiresAt, deviceLabel, lastSeenAt: now });
      await tx.update(users).set({ lastLoginAt: now }).where(eq(users.id, userId));
    });
    return;
  }
  const store = readLocalStore();
  store.sessions = store.sessions.filter((s) => Date.parse(s.expiresAt) > Date.now());
  store.sessions.push({
    id: crypto.randomUUID(),
    userId,
    tokenHash,
    expiresAt: expiresAt.toISOString(),
    createdAt: now.toISOString(),
    lastSeenAt: now.toISOString(),
    deviceLabel,
  });
  const user = store.users.find((u) => u.id === userId);
  if (user) user.lastLoginAt = now.toISOString();
  writeLocalStore(store);
}

const LAST_SEEN_INTERVAL_MS = 5 * 60 * 1000;

export async function getSessionUser(rawToken: string | undefined): Promise<UserRecord | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const seenBefore = new Date(now.getTime() - LAST_SEEN_INTERVAL_MS);
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const [row] = await db
      .select({ user: users, sessionId: sessions.id, lastSeenAt: sessions.lastSeenAt })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(
        and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now), eq(users.status, 'active')),
      )
      .limit(1);
    if (!row) return null;
    if (!row.lastSeenAt || row.lastSeenAt < seenBefore) {
      await db
        .update(sessions)
        .set({ lastSeenAt: now })
        .where(
          and(
            eq(sessions.id, row.sessionId),
            or(isNull(sessions.lastSeenAt), lt(sessions.lastSeenAt, seenBefore)),
          ),
        );
    }
    return hydratePostgresUser(row.user);
  }

  const store = readLocalStore();
  const sess = store.sessions.find(
    (s) => s.tokenHash === tokenHash && Date.parse(s.expiresAt) > now.getTime(),
  );
  if (!sess) return null;
  const u = store.users.find((x) => x.id === sess.userId);
  if (!u || u.status === 'disabled') return null;
  if (!sess.lastSeenAt || Date.parse(sess.lastSeenAt) < seenBefore.getTime()) {
    sess.lastSeenAt = now.toISOString();
    writeLocalStore(store);
  }
  return hydrateLocalUser(store, u);
}

export async function deleteSession(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    return;
  }
  const store = readLocalStore();
  store.sessions = store.sessions.filter((s) => s.tokenHash !== tokenHash);
  writeLocalStore(store);
}

export async function listUsers(): Promise<UserRecord[]> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db.select().from(users).orderBy(users.createdAt);
    return Promise.all(rows.map((u) => hydratePostgresUser(u)));
  }
  const store = readLocalStore();
  return store.users.map((u) => hydrateLocalUser(store, u));
}

export async function listAuthors(): Promise<AuthorRecord[]> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db.select().from(authors).orderBy(authors.displayName);
    return rows.map((a) => ({
      id: a.id,
      displayName: a.displayName,
      role: a.role,
      bio: a.bio,
      consentApproved: a.consentApproved,
    }));
  }
  return readLocalStore().authors;
}

export async function createAuthor(input: {
  displayName: string;
  role?: string;
  consentApproved: boolean;
}): Promise<AuthorRecord> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const [row] = await db
      .insert(authors)
      .values({
        displayName: input.displayName,
        role: input.role ?? null,
        consentApproved: input.consentApproved,
      })
      .returning();
    return {
      id: row!.id,
      displayName: row!.displayName,
      role: row!.role,
      bio: row!.bio,
      consentApproved: row!.consentApproved,
    };
  }
  const store = readLocalStore();
  const created: AuthorRecord = {
    id: crypto.randomUUID(),
    displayName: input.displayName,
    role: input.role ?? null,
    bio: null,
    consentApproved: input.consentApproved,
  };
  store.authors.push(created);
  writeLocalStore(store);
  return created;
}

export async function listCategories(): Promise<CategoryRecord[]> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db.select().from(categories).orderBy(categories.sortOrder);
    return rows.map((c) => ({
      slug: c.slug,
      nameEn: c.nameEn,
      nameId: c.nameId,
      sortOrder: c.sortOrder,
    }));
  }
  return readLocalStore().categories;
}

export type SaveArticleInput = {
  id?: string;
  locale: Locale;
  translationGroupId?: string;
  slug: string;
  title: string;
  dek: string;
  status: PublishStatus;
  categorySlug: InsightCategorySlug;
  seriesKey?: EditorialSeriesKey;
  tags?: string[];
  expectedRevision?: number;
  actorId?: string;
  authorId: string;
  reviewerId?: string | null;
  blocks: RichTextBlock[];
  references: { title: string; url: string }[];
  relatedServices: string[];
  featured: boolean;
  seo: { title?: string; description?: string };
};

function hydratePgArticle(
  a: typeof articles.$inferSelect,
  author: typeof authors.$inferSelect | null,
): CmsArticle {
  const seriesKey: EditorialSeriesKey = isEditorialSeriesKey(a.seriesKey)
    ? a.seriesKey
    : DEFAULT_EDITORIAL_SERIES_KEY;
  return {
    id: a.id,
    locale: a.locale,
    translationGroupId: a.translationGroupId,
    slug: a.slug,
    title: a.title,
    dek: a.dek,
    status: a.status,
    categorySlug: a.categorySlug as InsightCategorySlug,
    seriesKey,
    coverKey: resolveCoverKeyForSeries(seriesKey),
    tags: normalizeArticleTags(a.tagSlugs),
    revision: a.revision ?? 1,
    publishedSnapshotId: a.publishedSnapshotId ?? null,
    scheduledSnapshotId: a.scheduledSnapshotId ?? null,
    scheduledAt: a.scheduledAt ? a.scheduledAt.toISOString() : null,
    authorId: a.authorId,
    authorName: author?.displayName ?? 'colonyhub Editorial',
    authorRole: author?.role ?? 'Editorial',
    reviewerId: a.reviewerId ?? null,
    blocks: (a.contentJson as RichTextBlock[]) ?? [],
    references: (a.referencesJson as { title: string; url: string }[]) ?? [],
    relatedServices: a.relatedServices ?? [],
    featured: a.featured,
    seo: (a.seoJson as { title?: string; description?: string }) ?? {},
    publishedAt: a.publishedAt ? a.publishedAt.toISOString() : null,
    updatedAt: a.updatedAt.toISOString(),
    createdAt: a.createdAt.toISOString(),
  };
}

function hydratePgSnapshot(row: typeof articleSnapshots.$inferSelect): ArticleSnapshotRecord {
  const seriesKey: EditorialSeriesKey = isEditorialSeriesKey(row.seriesKey)
    ? row.seriesKey
    : DEFAULT_EDITORIAL_SERIES_KEY;
  const coverKey: EditorialCoverKey = isEditorialCoverKey(row.coverKey)
    ? row.coverKey
    : resolveCoverKeyForSeries(seriesKey);
  return {
    id: row.id,
    articleId: row.articleId,
    revision: row.revision,
    kind: row.kind === 'scheduled' ? 'scheduled' : 'published',
    locale: row.locale,
    translationGroupId: row.translationGroupId,
    slug: row.slug,
    title: row.title,
    dek: row.dek,
    categorySlug: row.categorySlug as InsightCategorySlug,
    seriesKey,
    coverKey,
    tags: normalizeArticleTags(row.tagSlugs),
    authorId: row.authorId,
    authorName: row.authorName,
    authorRole: row.authorRole,
    reviewerId: row.reviewerId ?? null,
    blocks: (row.blocksJson as RichTextBlock[]) ?? [],
    references: (row.referencesJson as { title: string; url: string }[]) ?? [],
    relatedServices: row.relatedServices ?? [],
    featured: row.featured,
    seo: (row.seoJson as { title?: string; description?: string }) ?? {},
    actorId: row.actorId,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function snapshotToCmsArticle(snap: ArticleSnapshotRecord, articleMeta?: {
  revision: number;
  scheduledSnapshotId: string | null;
  scheduledAt: string | null;
  updatedAt: string;
  createdAt: string;
}): CmsArticle {
  return {
    id: snap.articleId,
    locale: snap.locale,
    translationGroupId: snap.translationGroupId,
    slug: snap.slug,
    title: snap.title,
    dek: snap.dek,
    status: 'published',
    categorySlug: snap.categorySlug,
    seriesKey: snap.seriesKey,
    coverKey: snap.coverKey,
    tags: snap.tags,
    revision: articleMeta?.revision ?? snap.revision,
    publishedSnapshotId: snap.id,
    scheduledSnapshotId: articleMeta?.scheduledSnapshotId ?? null,
    scheduledAt: articleMeta?.scheduledAt ?? null,
    authorId: snap.authorId,
    authorName: snap.authorName,
    authorRole: snap.authorRole,
    reviewerId: snap.reviewerId,
    blocks: snap.blocks,
    references: snap.references,
    relatedServices: snap.relatedServices,
    featured: snap.featured,
    seo: snap.seo,
    publishedAt: snap.publishedAt ?? snap.createdAt,
    updatedAt: articleMeta?.updatedAt ?? snap.createdAt,
    createdAt: articleMeta?.createdAt ?? snap.createdAt,
  };
}

export function buildArticleRevalidationPaths(options: {
  locale: Locale;
  slug: string;
  previousSlug?: string;
  translationPath?: string;
}): string[] {
  const paths = new Set<string>([
    '/',
    '/id',
    '/insights',
    '/id/insights',
    '/insights/feed.xml',
    '/id/insights/feed.xml',
    '/sitemap.xml',
    '/sitemaps/insights.xml',
    '/llms.txt',
    localePath(options.locale, `/insights/${options.slug}`),
  ]);
  if (options.previousSlug && options.previousSlug !== options.slug) {
    paths.add(localePath(options.locale, `/insights/${options.previousSlug}`));
  }
  if (options.translationPath) {
    paths.add(options.translationPath);
  }
  return Array.from(paths);
}

export async function listAllCmsArticles(filter?: {
  locale?: Locale;
  status?: PublishStatus;
}): Promise<CmsArticle[]> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const conditions = [];
    if (filter?.locale) conditions.push(eq(articles.locale, filter.locale));
    if (filter?.status) conditions.push(eq(articles.status, filter.status));
    const rows = await db
      .select({ article: articles, author: authors })
      .from(articles)
      .leftJoin(authors, eq(articles.authorId, authors.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(articles.updatedAt));

    return rows.map(({ article: a, author }) => hydratePgArticle(a, author));
  }

  const store = readLocalStore();
  return store.articles
    .filter((a) => {
      if (filter?.locale && a.locale !== filter.locale) return false;
      if (filter?.status && a.status !== filter.status) return false;
      return true;
    })
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .map((a) => hydrateLocalArticle(store, a));
}

export async function getCmsArticleById(id: string): Promise<CmsArticle | null> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db
      .select({ article: articles, author: authors })
      .from(articles)
      .leftJoin(authors, eq(articles.authorId, authors.id))
      .where(eq(articles.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return hydratePgArticle(row.article, row.author);
  }

  const store = readLocalStore();
  const found = store.articles.find((a) => a.id === id);
  return found ? hydrateLocalArticle(store, found) : null;
}

function isMissingSchemaError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : typeof err === 'object' && err !== null && 'cause' in err && typeof (err as { cause?: { code?: unknown } }).cause?.code === 'string'
        ? String((err as { cause?: { code?: unknown } }).cause?.code)
        : '';
  return code === '42P01' || code === '42703';
}

/**
 * Public read model: reads ONLY immutable published snapshots (or legacy published rows before migration 0004).
 * Draft edits made after publication or scheduling never leak here.
 */
export async function listPublishedArticleSnapshots(filter?: {
  locale?: Locale;
  category?: InsightCategorySlug;
}): Promise<CmsArticle[]> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    try {
      const conditions = [isNotNull(articles.publishedSnapshotId)];
      if (filter?.locale) conditions.push(eq(articles.locale, filter.locale));
      const rows = await db
        .select({ article: articles, snap: articleSnapshots })
        .from(articles)
        .innerJoin(articleSnapshots, eq(articles.publishedSnapshotId, articleSnapshots.id))
        .where(and(...conditions))
        .orderBy(desc(articleSnapshots.publishedAt), desc(articles.id));

      return rows
        .map(({ article, snap }) =>
          snapshotToCmsArticle(hydratePgSnapshot(snap), {
            revision: article.revision,
            scheduledSnapshotId: article.scheduledSnapshotId ?? null,
            scheduledAt: article.scheduledAt ? article.scheduledAt.toISOString() : null,
            updatedAt: article.updatedAt.toISOString(),
            createdAt: article.createdAt.toISOString(),
          }),
        )
        .filter((a) => (!filter?.category ? true : a.categorySlug === filter.category));
    } catch (err) {
      if (!isMissingSchemaError(err)) throw err;
      // Pre-0004 zero-downtime fallback: query legacy published rows using only pre-0004 columns.
      const conditions = [eq(articles.status, 'published')];
      if (filter?.locale) conditions.push(eq(articles.locale, filter.locale));
      const rows = await db
        .select({
          id: articles.id,
          locale: articles.locale,
          translationGroupId: articles.translationGroupId,
          slug: articles.slug,
          title: articles.title,
          dek: articles.dek,
          status: articles.status,
          categorySlug: articles.categorySlug,
          tagSlugs: articles.tagSlugs,
          authorId: articles.authorId,
          reviewerId: articles.reviewerId,
          contentJson: articles.contentJson,
          referencesJson: articles.referencesJson,
          relatedServices: articles.relatedServices,
          featured: articles.featured,
          seoJson: articles.seoJson,
          publishedAt: articles.publishedAt,
          updatedAt: articles.updatedAt,
          createdAt: articles.createdAt,
          authorName: authors.displayName,
          authorRole: authors.role,
        })
        .from(articles)
        .leftJoin(authors, eq(articles.authorId, authors.id))
        .where(and(...conditions))
        .orderBy(desc(articles.publishedAt), desc(articles.id));

      return rows
        .map((r): CmsArticle => ({
          id: r.id,
          locale: r.locale,
          translationGroupId: r.translationGroupId,
          slug: r.slug,
          title: r.title,
          dek: r.dek,
          status: r.status,
          categorySlug: r.categorySlug as InsightCategorySlug,
          seriesKey: DEFAULT_EDITORIAL_SERIES_KEY,
          coverKey: DEFAULT_COVER_KEY,
          tags: normalizeArticleTags(r.tagSlugs),
          revision: 1,
          publishedSnapshotId: null,
          scheduledSnapshotId: null,
          scheduledAt: null,
          authorId: r.authorId,
          authorName: r.authorName ?? 'colonyhub Editorial',
          authorRole: r.authorRole ?? 'Editorial',
          reviewerId: r.reviewerId ?? null,
          blocks: (r.contentJson as RichTextBlock[]) ?? [],
          references: (r.referencesJson as { title: string; url: string }[]) ?? [],
          relatedServices: r.relatedServices ?? [],
          featured: r.featured,
          seo: (r.seoJson as { title?: string; description?: string }) ?? {},
          publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
          updatedAt: r.updatedAt.toISOString(),
          createdAt: r.createdAt.toISOString(),
        }))
        .filter((a) => (!filter?.category ? true : a.categorySlug === filter.category));
    }
  }

  const store = readLocalStore();
  const snaps = store.articleSnapshots ?? [];
  const results: CmsArticle[] = [];
  for (const row of store.articles) {
    if (filter?.locale && row.locale !== filter.locale) continue;
    if (row.publishedSnapshotId) {
      const snap = snaps.find((s) => s.id === row.publishedSnapshotId);
      if (snap) {
        const hydrated = snapshotToCmsArticle(snap, {
          revision: row.revision ?? 1,
          scheduledSnapshotId: row.scheduledSnapshotId ?? null,
          scheduledAt: row.scheduledAt ?? null,
          updatedAt: row.updatedAt,
          createdAt: row.createdAt,
        });
        if (!filter?.category || hydrated.categorySlug === filter.category) results.push(hydrated);
      }
      continue;
    }
    // Legacy compatibility: published local row created before Track 06 snapshots existed.
    if (row.status === 'published') {
      const hydrated = hydrateLocalArticle(store, row);
      if (!filter?.category || hydrated.categorySlug === filter.category) results.push(hydrated);
    }
  }
  return results.sort((a, b) => {
    const dt = Date.parse(b.publishedAt ?? b.createdAt) - Date.parse(a.publishedAt ?? a.createdAt);
    return dt !== 0 ? dt : b.id.localeCompare(a.id);
  });
}

/**
 * Dedicated RSS feed query: projects only header/metadata fields (no body blocks),
 * ordered strictly by publishedAt DESC, articleId DESC, capped at `limit` (default 20).
 */
export async function listRssFeedArticles(
  locale: Locale,
  limit = 20,
): Promise<RssArticleProjection[]> {
  const safeLimit = Math.max(1, Math.min(50, limit));
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    try {
      const rows = await db
        .select({
          articleId: articles.id,
          locale: articleSnapshots.locale,
          slug: articleSnapshots.slug,
          title: articleSnapshots.title,
          dek: articleSnapshots.dek,
          categorySlug: articleSnapshots.categorySlug,
          seriesKey: articleSnapshots.seriesKey,
          coverKey: articleSnapshots.coverKey,
          authorName: articleSnapshots.authorName,
          publishedAt: sql<Date>`COALESCE(${articleSnapshots.publishedAt}, ${articles.publishedAt}, ${articleSnapshots.createdAt})`,
        })
        .from(articles)
        .innerJoin(articleSnapshots, eq(articles.publishedSnapshotId, articleSnapshots.id))
        .where(and(eq(articles.locale, locale), isNotNull(articles.publishedSnapshotId)))
        .orderBy(
          desc(sql`COALESCE(${articleSnapshots.publishedAt}, ${articles.publishedAt}, ${articleSnapshots.createdAt})`),
          desc(articles.id),
        )
        .limit(safeLimit);

      return rows.map((r) => {
        const seriesKey: EditorialSeriesKey = isEditorialSeriesKey(r.seriesKey)
          ? r.seriesKey
          : DEFAULT_EDITORIAL_SERIES_KEY;
        const coverKey: EditorialCoverKey = isEditorialCoverKey(r.coverKey)
          ? r.coverKey
          : resolveCoverKeyForSeries(seriesKey);
        return {
          articleId: r.articleId,
          locale: r.locale,
          slug: r.slug,
          title: r.title,
          dek: r.dek,
          categorySlug: r.categorySlug as InsightCategorySlug,
          seriesKey,
          coverKey,
          authorName: r.authorName,
          publishedAt:
            r.publishedAt instanceof Date ? r.publishedAt.toISOString() : new Date(r.publishedAt).toISOString(),
        };
      });
    } catch (err) {
      if (!isMissingSchemaError(err)) throw err;
      const legacy = await listPublishedArticleSnapshots({ locale });
      return legacy.slice(0, safeLimit).map((a) => ({
        articleId: a.id,
        locale: a.locale,
        slug: a.slug,
        title: a.title,
        dek: a.dek,
        categorySlug: a.categorySlug,
        seriesKey: a.seriesKey,
        coverKey: a.coverKey,
        authorName: a.authorName,
        publishedAt: a.publishedAt ?? a.createdAt,
      }));
    }
  }

  const published = await listPublishedArticleSnapshots({ locale });
  return published.slice(0, safeLimit).map((a) => ({
    articleId: a.id,
    locale: a.locale,
    slug: a.slug,
    title: a.title,
    dek: a.dek,
    categorySlug: a.categorySlug,
    seriesKey: a.seriesKey,
    coverKey: a.coverKey,
    authorName: a.authorName,
    publishedAt: a.publishedAt ?? a.createdAt,
  }));
}

export async function getCmsArticleByLocaleSlug(
  locale: Locale,
  slug: string,
  options?: { includeDrafts?: boolean },
): Promise<{ article: CmsArticle | null; redirectToSlug?: string }> {
  if (options?.includeDrafts) {
    const all = await listAllCmsArticles({ locale });
    const direct = all.find((a) => a.slug === slug);
    if (direct) return { article: direct };
  }

  const published = await listPublishedArticleSnapshots({ locale });
  const liveDirect = published.find((a) => a.slug === slug);
  if (liveDirect) return { article: liveDirect };

  // Check historical slug redirects (SEO.md §3.5) — only redirect to currently published snapshots.
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const redir = await db
      .select({ articleId: articleSlugRedirects.articleId })
      .from(articleSlugRedirects)
      .where(and(eq(articleSlugRedirects.locale, locale), eq(articleSlugRedirects.oldSlug, slug)))
      .limit(1);
    const targetId = redir[0]?.articleId;
    if (targetId) {
      const liveTarget = published.find((a) => a.id === targetId);
      if (liveTarget && liveTarget.slug !== slug) {
        return { article: null, redirectToSlug: liveTarget.slug };
      }
    }
    return { article: null };
  }

  const store = readLocalStore();
  const redir = store.slugRedirects.find((r) => r.locale === locale && r.oldSlug === slug);
  if (redir) {
    const liveTarget = published.find((a) => a.id === redir.articleId);
    if (liveTarget && liveTarget.slug !== slug) {
      return { article: null, redirectToSlug: liveTarget.slug };
    }
  }
  return { article: null };
}

export async function getCmsArticleTranslation(
  translationGroupId: string,
  targetLocale: Locale,
  options?: { includeDrafts?: boolean },
): Promise<CmsArticle | null> {
  if (options?.includeDrafts) {
    const all = await listAllCmsArticles({ locale: targetLocale });
    return all.find((a) => a.translationGroupId === translationGroupId) ?? null;
  }
  const published = await listPublishedArticleSnapshots({ locale: targetLocale });
  return published.find((a) => a.translationGroupId === translationGroupId) ?? null;
}

export async function getArticleEditorialState(articleId: string): Promise<{
  article: CmsArticle;
  publishedSnapshot: ArticleSnapshotRecord | null;
  scheduledSnapshot: ArticleSnapshotRecord | null;
  activeJob: ArticleScheduleJobRecord | null;
  recentJobs: ArticleScheduleJobRecord[];
  revalidationQueue: ArticleRevalidationQueueRecord[];
} | null> {
  const article = await getCmsArticleById(articleId);
  if (!article) return null;

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const [snapRows, jobRows, queueRows] = await Promise.all([
      db.select().from(articleSnapshots).where(eq(articleSnapshots.articleId, articleId)),
      db
        .select()
        .from(articleScheduleJobs)
        .where(eq(articleScheduleJobs.articleId, articleId))
        .orderBy(desc(articleScheduleJobs.createdAt))
        .limit(10),
      db
        .select()
        .from(articleRevalidationQueue)
        .where(eq(articleRevalidationQueue.articleId, articleId))
        .orderBy(desc(articleRevalidationQueue.createdAt))
        .limit(10),
    ]);
    const snaps = snapRows.map(hydratePgSnapshot);
    const recentJobs: ArticleScheduleJobRecord[] = jobRows.map((j) => ({
      id: j.id,
      articleId: j.articleId,
      snapshotId: j.snapshotId,
      scheduledAt: j.scheduledAt.toISOString(),
      status: j.status as ArticleScheduleJobStatus,
      actorId: j.actorId,
      publishedAt: j.publishedAt ? j.publishedAt.toISOString() : null,
      attempts: j.attempts,
      lastError: j.lastError ?? null,
      createdAt: j.createdAt.toISOString(),
      updatedAt: j.updatedAt.toISOString(),
    }));
    const revalidationQueue: ArticleRevalidationQueueRecord[] = queueRows.map((q) => ({
      id: q.id,
      articleId: q.articleId,
      operationKey: q.operationKey,
      paths: q.pathsJson ?? [],
      status: q.status as ArticleRevalidationQueueRecord['status'],
      attempts: q.attempts,
      lastError: q.lastError ?? null,
      createdAt: q.createdAt.toISOString(),
      sentAt: q.sentAt ? q.sentAt.toISOString() : null,
    }));
    return {
      article,
      publishedSnapshot: article.publishedSnapshotId
        ? (snaps.find((s) => s.id === article.publishedSnapshotId) ?? null)
        : null,
      scheduledSnapshot: article.scheduledSnapshotId
        ? (snaps.find((s) => s.id === article.scheduledSnapshotId) ?? null)
        : null,
      activeJob: recentJobs.find((j) => j.status === 'pending') ?? null,
      recentJobs,
      revalidationQueue,
    };
  }

  const store = readLocalStore();
  const snaps = (store.articleSnapshots ?? []).filter((s) => s.articleId === articleId);
  const recentJobs = (store.articleScheduleJobs ?? [])
    .filter((j) => j.articleId === articleId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 10);
  const revalidationQueue = (store.articleRevalidationQueue ?? [])
    .filter((q) => q.articleId === articleId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 10);
  return {
    article,
    publishedSnapshot: article.publishedSnapshotId
      ? (snaps.find((s) => s.id === article.publishedSnapshotId) ?? null)
      : null,
    scheduledSnapshot: article.scheduledSnapshotId
      ? (snaps.find((s) => s.id === article.scheduledSnapshotId) ?? null)
      : null,
    activeJob: recentJobs.find((j) => j.status === 'pending') ?? null,
    recentJobs,
    revalidationQueue,
  };
}

export async function saveCmsArticle(
  input: SaveArticleInput,
): Promise<{ article: CmsArticle; previousSlug?: string; revalidationPaths?: string[] }> {
  const now = new Date();
  const cleanSlug = input.slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!cleanSlug) {
    throw new Error('Invalid slug');
  }

  const seriesKey: EditorialSeriesKey = isEditorialSeriesKey(input.seriesKey)
    ? input.seriesKey
    : DEFAULT_EDITORIAL_SERIES_KEY;
  const coverKey: EditorialCoverKey = resolveCoverKeyForSeries(seriesKey);
  const tags = normalizeArticleTags(input.tags);
  const actorId = input.actorId?.trim() || 'editor';

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    return db.transaction(async (tx) => {
      if (input.id) {
        const lockedRows = await tx
          .select()
          .from(articles)
          .where(eq(articles.id, input.id))
          .for('update');
        const existing = lockedRows[0];
        if (!existing) throw new Error('Article not found');
        if (input.expectedRevision !== undefined && existing.revision !== input.expectedRevision) {
          throw new RevisionConflictError(existing.revision);
        }

        const [authorRow] = await tx
          .select()
          .from(authors)
          .where(eq(authors.id, input.authorId))
          .limit(1);
        const authorName = authorRow?.displayName ?? 'colonyhub Editorial';
        const authorRole = authorRow?.role ?? 'Editorial';

        const prevSnap = existing.publishedSnapshotId
          ? (
              await tx
                .select()
                .from(articleSnapshots)
                .where(eq(articleSnapshots.id, existing.publishedSnapshotId))
                .limit(1)
            )[0]
          : undefined;
        const prevPublishedSlug = prevSnap?.slug ?? (existing.status === 'published' ? existing.slug : undefined);
        const nextRevision = (existing.revision ?? 1) + 1;

        let nextPublishedSnapshotId = existing.publishedSnapshotId ?? null;
        let nextScheduledSnapshotId = existing.scheduledSnapshotId ?? null;
        let nextScheduledAt = existing.scheduledAt ?? null;
        let nextPublishedAt = existing.publishedAt ?? null;
        let previousSlug: string | undefined;
        let revalidationPaths: string[] | undefined;

        if (input.status === 'published') {
          // Publish now: freeze reviewed snapshot, supersede any pending schedule, record redirect if live slug changed.
          const pubDate = existing.publishedAt ?? now;
          const [snap] = await tx
            .insert(articleSnapshots)
            .values({
              articleId: existing.id,
              revision: nextRevision,
              kind: 'published',
              locale: input.locale,
              translationGroupId: input.translationGroupId ?? existing.translationGroupId,
              slug: cleanSlug,
              title: input.title.trim(),
              dek: input.dek.trim(),
              categorySlug: input.categorySlug,
              seriesKey,
              coverKey,
              tagSlugs: tags,
              authorId: input.authorId,
              authorName,
              authorRole,
              reviewerId: input.reviewerId ?? null,
              blocksJson: input.blocks,
              referencesJson: input.references,
              relatedServices: input.relatedServices,
              featured: input.featured,
              seoJson: input.seo,
              actorId,
              publishedAt: pubDate,
            })
            .returning();

          if (prevPublishedSlug && prevPublishedSlug !== cleanSlug) {
            previousSlug = prevPublishedSlug;
            await tx
              .insert(articleSlugRedirects)
              .values({ locale: input.locale, oldSlug: prevPublishedSlug, articleId: existing.id })
              .onConflictDoNothing();
          }

          await tx
            .update(articleScheduleJobs)
            .set({ status: 'superseded', updatedAt: now })
            .where(and(eq(articleScheduleJobs.articleId, existing.id), eq(articleScheduleJobs.status, 'pending')));

          nextPublishedSnapshotId = snap!.id;
          nextScheduledSnapshotId = null;
          nextScheduledAt = null;
          nextPublishedAt = pubDate;
          revalidationPaths = buildArticleRevalidationPaths({
            locale: input.locale,
            slug: cleanSlug,
            previousSlug,
          });
          await tx
            .insert(articleRevalidationQueue)
            .values({
              articleId: existing.id,
              operationKey: `publish:${snap!.id}`,
              pathsJson: revalidationPaths,
              status: 'pending',
            })
            .onConflictDoNothing();
        } else if (input.status === 'archived') {
          // Archive: revoke published snapshot and cancel any active schedule in the same transaction.
          await tx
            .update(articleScheduleJobs)
            .set({ status: 'cancelled', updatedAt: now })
            .where(and(eq(articleScheduleJobs.articleId, existing.id), eq(articleScheduleJobs.status, 'pending')));

          nextPublishedSnapshotId = null;
          nextScheduledSnapshotId = null;
          nextScheduledAt = null;
          revalidationPaths = buildArticleRevalidationPaths({
            locale: input.locale,
            slug: prevPublishedSlug ?? cleanSlug,
          });
          await tx
            .insert(articleRevalidationQueue)
            .values({
              articleId: existing.id,
              operationKey: `archive:${existing.id}:${nextRevision}`,
              pathsJson: revalidationPaths,
              status: 'pending',
            })
            .onConflictDoNothing();
        }
        // For draft/review saves: working copy updates, publishedSnapshotId and scheduledSnapshotId stay intact.

        const [updatedRow] = await tx
          .update(articles)
          .set({
            locale: input.locale,
            translationGroupId: input.translationGroupId ?? existing.translationGroupId,
            slug: cleanSlug,
            title: input.title.trim(),
            dek: input.dek.trim(),
            status: input.status,
            categorySlug: input.categorySlug,
            seriesKey,
            tagSlugs: tags,
            revision: nextRevision,
            publishedSnapshotId: nextPublishedSnapshotId,
            scheduledSnapshotId: nextScheduledSnapshotId,
            scheduledAt: nextScheduledAt,
            authorId: input.authorId,
            reviewerId: input.reviewerId ?? null,
            contentJson: input.blocks,
            referencesJson: input.references,
            relatedServices: input.relatedServices,
            featured: input.featured,
            seoJson: input.seo,
            publishedAt: nextPublishedAt,
            updatedAt: now,
          })
          .where(eq(articles.id, existing.id))
          .returning();

        return {
          article: hydratePgArticle(updatedRow!, authorRow ?? null),
          previousSlug,
          revalidationPaths,
        };
      }

      // Create new article
      const id = crypto.randomUUID();
      const translationGroupId = input.translationGroupId ?? crypto.randomUUID();
      const [authorRow] = await tx
        .select()
        .from(authors)
        .where(eq(authors.id, input.authorId))
        .limit(1);
      const authorName = authorRow?.displayName ?? 'colonyhub Editorial';
      const authorRole = authorRow?.role ?? 'Editorial';

      const [inserted] = await tx
        .insert(articles)
        .values({
          id,
          locale: input.locale,
          translationGroupId,
          slug: cleanSlug,
          title: input.title.trim(),
          dek: input.dek.trim(),
          status: input.status,
          categorySlug: input.categorySlug,
          seriesKey,
          tagSlugs: tags,
          revision: 1,
          authorId: input.authorId,
          reviewerId: input.reviewerId ?? null,
          contentJson: input.blocks,
          referencesJson: input.references,
          relatedServices: input.relatedServices,
          featured: input.featured,
          seoJson: input.seo,
          publishedAt: input.status === 'published' ? now : null,
          updatedAt: now,
          createdAt: now,
        })
        .returning();

      let finalRow = inserted!;
      let revalidationPaths: string[] | undefined;
      if (input.status === 'published') {
        const [snap] = await tx
          .insert(articleSnapshots)
          .values({
            articleId: id,
            revision: 1,
            kind: 'published',
            locale: input.locale,
            translationGroupId,
            slug: cleanSlug,
            title: input.title.trim(),
            dek: input.dek.trim(),
            categorySlug: input.categorySlug,
            seriesKey,
            coverKey,
            tagSlugs: tags,
            authorId: input.authorId,
            authorName,
            authorRole,
            reviewerId: input.reviewerId ?? null,
            blocksJson: input.blocks,
            referencesJson: input.references,
            relatedServices: input.relatedServices,
            featured: input.featured,
            seoJson: input.seo,
            actorId,
            publishedAt: now,
          })
          .returning();

        const [linked] = await tx
          .update(articles)
          .set({ publishedSnapshotId: snap!.id })
          .where(eq(articles.id, id))
          .returning();
        finalRow = linked!;

        revalidationPaths = buildArticleRevalidationPaths({ locale: input.locale, slug: cleanSlug });
        await tx
          .insert(articleRevalidationQueue)
          .values({
            articleId: id,
            operationKey: `publish:${snap!.id}`,
            pathsJson: revalidationPaths,
            status: 'pending',
          })
          .onConflictDoNothing();
      }

      return { article: hydratePgArticle(finalRow, authorRow ?? null), revalidationPaths };
    });
  }

  // Local shared JSON store mode (exact parity with Postgres transaction semantics)
  const store = readLocalStore();
  store.articleSnapshots = store.articleSnapshots ?? [];
  store.articleScheduleJobs = store.articleScheduleJobs ?? [];
  store.articleRevalidationQueue = store.articleRevalidationQueue ?? [];

  const slugConflict = store.articles.find(
    (a) => a.locale === input.locale && a.slug === cleanSlug && a.id !== input.id,
  );
  if (slugConflict) {
    throw new Error(`Slug "${cleanSlug}" already exists for locale "${input.locale}"`);
  }
  const liveSlugConflict = store.articles.find((a) => {
    if (a.id === input.id || a.locale !== input.locale || !a.publishedSnapshotId) return false;
    const snap = store.articleSnapshots?.find((s) => s.id === a.publishedSnapshotId);
    return snap?.slug === cleanSlug;
  });
  if (liveSlugConflict) {
    throw new Error(`Published slug "${cleanSlug}" is already in use for locale "${input.locale}"`);
  }

  const author = store.authors.find((a) => a.id === input.authorId);
  const authorName = author?.displayName ?? 'colonyhub Editorial';
  const authorRole = author?.role ?? 'Editorial';

  if (input.id) {
    const idx = store.articles.findIndex((a) => a.id === input.id);
    if (idx < 0) throw new Error('Article not found');
    const existing = store.articles[idx]!;
    const currentRevision = existing.revision ?? 1;
    if (input.expectedRevision !== undefined && currentRevision !== input.expectedRevision) {
      throw new RevisionConflictError(currentRevision);
    }

    const nextRevision = currentRevision + 1;
    const prevSnap = existing.publishedSnapshotId
      ? store.articleSnapshots.find((s) => s.id === existing.publishedSnapshotId)
      : undefined;
    const prevPublishedSlug = prevSnap?.slug ?? (existing.status === 'published' ? existing.slug : undefined);

    let nextPublishedSnapshotId = existing.publishedSnapshotId ?? null;
    let nextScheduledSnapshotId = existing.scheduledSnapshotId ?? null;
    let nextScheduledAt = existing.scheduledAt ?? null;
    let nextPublishedAt = existing.publishedAt ?? null;
    let previousSlug: string | undefined;
    let revalidationPaths: string[] | undefined;

    if (input.status === 'published') {
      const pubIso = existing.publishedAt ?? now.toISOString();
      const snap: ArticleSnapshotRecord = {
        id: crypto.randomUUID(),
        articleId: existing.id,
        revision: nextRevision,
        kind: 'published',
        locale: input.locale,
        translationGroupId: input.translationGroupId ?? existing.translationGroupId,
        slug: cleanSlug,
        title: input.title.trim(),
        dek: input.dek.trim(),
        categorySlug: input.categorySlug,
        seriesKey,
        coverKey,
        tags,
        authorId: input.authorId,
        authorName,
        authorRole,
        reviewerId: input.reviewerId ?? null,
        blocks: input.blocks,
        references: input.references,
        relatedServices: input.relatedServices,
        featured: input.featured,
        seo: input.seo,
        actorId,
        publishedAt: pubIso,
        createdAt: now.toISOString(),
      };
      store.articleSnapshots.push(snap);

      if (prevPublishedSlug && prevPublishedSlug !== cleanSlug) {
        previousSlug = prevPublishedSlug;
        if (!store.slugRedirects.some((r) => r.locale === input.locale && r.oldSlug === prevPublishedSlug)) {
          store.slugRedirects.push({
            id: crypto.randomUUID(),
            locale: input.locale,
            oldSlug: prevPublishedSlug,
            articleId: existing.id,
          });
        }
      }

      for (const job of store.articleScheduleJobs) {
        if (job.articleId === existing.id && job.status === 'pending') {
          job.status = 'superseded';
          job.updatedAt = now.toISOString();
        }
      }

      nextPublishedSnapshotId = snap.id;
      nextScheduledSnapshotId = null;
      nextScheduledAt = null;
      nextPublishedAt = pubIso;
      revalidationPaths = buildArticleRevalidationPaths({
        locale: input.locale,
        slug: cleanSlug,
        previousSlug,
      });
      store.articleRevalidationQueue.push({
        id: crypto.randomUUID(),
        articleId: existing.id,
        operationKey: `publish:${snap.id}`,
        paths: revalidationPaths,
        status: 'pending',
        attempts: 0,
        lastError: null,
        createdAt: now.toISOString(),
        sentAt: null,
      });
    } else if (input.status === 'archived') {
      for (const job of store.articleScheduleJobs) {
        if (job.articleId === existing.id && job.status === 'pending') {
          job.status = 'cancelled';
          job.updatedAt = now.toISOString();
        }
      }
      nextPublishedSnapshotId = null;
      nextScheduledSnapshotId = null;
      nextScheduledAt = null;
      revalidationPaths = buildArticleRevalidationPaths({
        locale: input.locale,
        slug: prevPublishedSlug ?? cleanSlug,
      });
      store.articleRevalidationQueue.push({
        id: crypto.randomUUID(),
        articleId: existing.id,
        operationKey: `archive:${existing.id}:${nextRevision}`,
        paths: revalidationPaths,
        status: 'pending',
        attempts: 0,
        lastError: null,
        createdAt: now.toISOString(),
        sentAt: null,
      });
    }

    const updated: LocalStoreShape['articles'][number] = {
      ...existing,
      locale: input.locale,
      translationGroupId: input.translationGroupId ?? existing.translationGroupId,
      slug: cleanSlug,
      title: input.title.trim(),
      dek: input.dek.trim(),
      status: input.status,
      categorySlug: input.categorySlug,
      seriesKey,
      coverKey,
      tags,
      revision: nextRevision,
      publishedSnapshotId: nextPublishedSnapshotId,
      scheduledSnapshotId: nextScheduledSnapshotId,
      scheduledAt: nextScheduledAt,
      authorId: input.authorId,
      reviewerId: input.reviewerId ?? null,
      blocks: input.blocks,
      references: input.references,
      relatedServices: input.relatedServices,
      featured: input.featured,
      seo: input.seo,
      publishedAt: nextPublishedAt,
      updatedAt: now.toISOString(),
    };
    store.articles[idx] = updated;
    writeLocalStore(store);
    return { article: hydrateLocalArticle(store, updated), previousSlug, revalidationPaths };
  }

  const id = crypto.randomUUID();
  const translationGroupId = input.translationGroupId ?? crypto.randomUUID();
  let publishedSnapshotId: string | null = null;
  let revalidationPaths: string[] | undefined;

  if (input.status === 'published') {
    const snap: ArticleSnapshotRecord = {
      id: crypto.randomUUID(),
      articleId: id,
      revision: 1,
      kind: 'published',
      locale: input.locale,
      translationGroupId,
      slug: cleanSlug,
      title: input.title.trim(),
      dek: input.dek.trim(),
      categorySlug: input.categorySlug,
      seriesKey,
      coverKey,
      tags,
      authorId: input.authorId,
      authorName,
      authorRole,
      reviewerId: input.reviewerId ?? null,
      blocks: input.blocks,
      references: input.references,
      relatedServices: input.relatedServices,
      featured: input.featured,
      seo: input.seo,
      actorId,
      publishedAt: now.toISOString(),
      createdAt: now.toISOString(),
    };
    store.articleSnapshots.push(snap);
    publishedSnapshotId = snap.id;
    revalidationPaths = buildArticleRevalidationPaths({ locale: input.locale, slug: cleanSlug });
    store.articleRevalidationQueue.push({
      id: crypto.randomUUID(),
      articleId: id,
      operationKey: `publish:${snap.id}`,
      paths: revalidationPaths,
      status: 'pending',
      attempts: 0,
      lastError: null,
      createdAt: now.toISOString(),
      sentAt: null,
    });
  }

  const created: LocalStoreShape['articles'][number] = {
    id,
    locale: input.locale,
    translationGroupId,
    slug: cleanSlug,
    title: input.title.trim(),
    dek: input.dek.trim(),
    status: input.status,
    categorySlug: input.categorySlug,
    seriesKey,
    coverKey,
    tags,
    revision: 1,
    publishedSnapshotId,
    scheduledSnapshotId: null,
    scheduledAt: null,
    authorId: input.authorId,
    reviewerId: input.reviewerId ?? null,
    blocks: input.blocks,
    references: input.references,
    relatedServices: input.relatedServices,
    featured: input.featured,
    seo: input.seo,
    publishedAt: input.status === 'published' ? now.toISOString() : null,
    updatedAt: now.toISOString(),
    createdAt: now.toISOString(),
  };
  store.articles.push(created);
  writeLocalStore(store);
  return { article: hydrateLocalArticle(store, created), revalidationPaths };
}

export type ScheduleArticleResult =
  | { ok: true; article: CmsArticle; snapshot: ArticleSnapshotRecord; job: ArticleScheduleJobRecord }
  | { ok: false; reason: 'not_found' | 'invalid_time' | 'conflict'; currentRevision?: number; error: string };

/**
 * Freezes the current working revision into an immutable scheduled snapshot and creates one active
 * pending schedule job. Previous published snapshot (if any) stays live until the job executes.
 */
export async function scheduleCmsArticle(input: {
  articleId: string;
  scheduledAt: string;
  expectedRevision: number;
  actorId: string;
  reviewerId?: string | null;
}): Promise<ScheduleArticleResult> {
  const scheduledDate = new Date(input.scheduledAt);
  if (Number.isNaN(scheduledDate.getTime())) {
    return { ok: false, reason: 'invalid_time', error: 'Invalid scheduledAt timestamp.' };
  }
  const now = new Date();

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    return db.transaction(async (tx) => {
      const rows = await tx.select().from(articles).where(eq(articles.id, input.articleId)).for('update');
      const existing = rows[0];
      if (!existing) return { ok: false, reason: 'not_found', error: 'Article not found.' };
      if (existing.revision !== input.expectedRevision) {
        return {
          ok: false,
          reason: 'conflict',
          currentRevision: existing.revision,
          error: 'Article changed since you loaded it. Reload latest draft before scheduling.',
        };
      }
      const [authorRow] = await tx.select().from(authors).where(eq(authors.id, existing.authorId)).limit(1);
      const seriesKey: EditorialSeriesKey = isEditorialSeriesKey(existing.seriesKey)
        ? existing.seriesKey
        : DEFAULT_EDITORIAL_SERIES_KEY;
      const coverKey = resolveCoverKeyForSeries(seriesKey);
      const nextRevision = existing.revision + 1;

      const [snapRow] = await tx
        .insert(articleSnapshots)
        .values({
          articleId: existing.id,
          revision: nextRevision,
          kind: 'scheduled',
          locale: existing.locale,
          translationGroupId: existing.translationGroupId,
          slug: existing.slug,
          title: existing.title,
          dek: existing.dek,
          categorySlug: existing.categorySlug,
          seriesKey,
          coverKey,
          tagSlugs: existing.tagSlugs ?? [],
          authorId: existing.authorId,
          authorName: authorRow?.displayName ?? 'colonyhub Editorial',
          authorRole: authorRow?.role ?? 'Editorial',
          reviewerId: input.reviewerId ?? existing.reviewerId ?? null,
          blocksJson: existing.contentJson,
          referencesJson: existing.referencesJson,
          relatedServices: existing.relatedServices ?? [],
          featured: existing.featured,
          seoJson: existing.seoJson,
          actorId: input.actorId,
          publishedAt: null,
        })
        .returning();

      await tx
        .update(articleScheduleJobs)
        .set({ status: 'superseded', updatedAt: now })
        .where(and(eq(articleScheduleJobs.articleId, existing.id), eq(articleScheduleJobs.status, 'pending')));

      const [jobRow] = await tx
        .insert(articleScheduleJobs)
        .values({
          articleId: existing.id,
          snapshotId: snapRow!.id,
          scheduledAt: scheduledDate,
          status: 'pending',
          actorId: input.actorId,
          updatedAt: now,
        })
        .returning();

      const [updatedArticle] = await tx
        .update(articles)
        .set({
          revision: nextRevision,
          scheduledSnapshotId: snapRow!.id,
          scheduledAt: scheduledDate,
          reviewerId: input.reviewerId ?? existing.reviewerId ?? null,
          updatedAt: now,
        })
        .where(eq(articles.id, existing.id))
        .returning();

      return {
        ok: true,
        article: hydratePgArticle(updatedArticle!, authorRow ?? null),
        snapshot: hydratePgSnapshot(snapRow!),
        job: {
          id: jobRow!.id,
          articleId: jobRow!.articleId,
          snapshotId: jobRow!.snapshotId,
          scheduledAt: jobRow!.scheduledAt.toISOString(),
          status: 'pending',
          actorId: jobRow!.actorId,
          publishedAt: null,
          attempts: jobRow!.attempts,
          lastError: null,
          createdAt: jobRow!.createdAt.toISOString(),
          updatedAt: jobRow!.updatedAt.toISOString(),
        },
      };
    });
  }

  const store = readLocalStore();
  store.articleSnapshots = store.articleSnapshots ?? [];
  store.articleScheduleJobs = store.articleScheduleJobs ?? [];

  const idx = store.articles.findIndex((a) => a.id === input.articleId);
  if (idx < 0) return { ok: false, reason: 'not_found', error: 'Article not found.' };
  const existing = store.articles[idx]!;
  const currentRevision = existing.revision ?? 1;
  if (currentRevision !== input.expectedRevision) {
    return {
      ok: false,
      reason: 'conflict',
      currentRevision,
      error: 'Article changed since you loaded it. Reload latest draft before scheduling.',
    };
  }

  const hydrated = hydrateLocalArticle(store, existing);
  const nextRevision = currentRevision + 1;
  const coverKey = resolveCoverKeyForSeries(hydrated.seriesKey);
  const snap: ArticleSnapshotRecord = {
    id: crypto.randomUUID(),
    articleId: existing.id,
    revision: nextRevision,
    kind: 'scheduled',
    locale: hydrated.locale,
    translationGroupId: hydrated.translationGroupId,
    slug: hydrated.slug,
    title: hydrated.title,
    dek: hydrated.dek,
    categorySlug: hydrated.categorySlug,
    seriesKey: hydrated.seriesKey,
    coverKey,
    tags: hydrated.tags,
    authorId: hydrated.authorId,
    authorName: hydrated.authorName,
    authorRole: hydrated.authorRole,
    reviewerId: input.reviewerId ?? hydrated.reviewerId ?? null,
    blocks: hydrated.blocks,
    references: hydrated.references,
    relatedServices: hydrated.relatedServices,
    featured: hydrated.featured,
    seo: hydrated.seo,
    actorId: input.actorId,
    publishedAt: null,
    createdAt: now.toISOString(),
  };
  store.articleSnapshots.push(snap);

  for (const j of store.articleScheduleJobs) {
    if (j.articleId === existing.id && j.status === 'pending') {
      j.status = 'superseded';
      j.updatedAt = now.toISOString();
    }
  }

  const job: ArticleScheduleJobRecord = {
    id: crypto.randomUUID(),
    articleId: existing.id,
    snapshotId: snap.id,
    scheduledAt: scheduledDate.toISOString(),
    status: 'pending',
    actorId: input.actorId,
    publishedAt: null,
    attempts: 0,
    lastError: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  store.articleScheduleJobs.push(job);

  const updated: LocalStoreShape['articles'][number] = {
    ...existing,
    revision: nextRevision,
    scheduledSnapshotId: snap.id,
    scheduledAt: scheduledDate.toISOString(),
    reviewerId: input.reviewerId ?? existing.reviewerId ?? null,
    updatedAt: now.toISOString(),
  };
  store.articles[idx] = updated;
  writeLocalStore(store);

  return { ok: true, article: hydrateLocalArticle(store, updated), snapshot: snap, job };
}

export type CancelScheduleResult =
  | { ok: true; article: CmsArticle; cancelledJobId: string | null }
  | { ok: false; reason: 'not_found' | 'conflict'; currentRevision?: number; error: string };

export async function cancelArticleSchedule(input: {
  articleId: string;
  expectedRevision: number;
  actorId: string;
}): Promise<CancelScheduleResult> {
  const now = new Date();

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    return db.transaction(async (tx) => {
      const rows = await tx.select().from(articles).where(eq(articles.id, input.articleId)).for('update');
      const existing = rows[0];
      if (!existing) return { ok: false, reason: 'not_found', error: 'Article not found.' };
      if (existing.revision !== input.expectedRevision) {
        return {
          ok: false,
          reason: 'conflict',
          currentRevision: existing.revision,
          error: 'Article changed before cancel. Reload latest state.',
        };
      }

      const cancelled = await tx
        .update(articleScheduleJobs)
        .set({ status: 'cancelled', updatedAt: now })
        .where(and(eq(articleScheduleJobs.articleId, existing.id), eq(articleScheduleJobs.status, 'pending')))
        .returning({ id: articleScheduleJobs.id });

      const [updated] = await tx
        .update(articles)
        .set({
          revision: existing.revision + 1,
          scheduledSnapshotId: null,
          scheduledAt: null,
          updatedAt: now,
        })
        .where(eq(articles.id, existing.id))
        .returning();

      const [authorRow] = await tx.select().from(authors).where(eq(authors.id, existing.authorId)).limit(1);
      return {
        ok: true,
        article: hydratePgArticle(updated!, authorRow ?? null),
        cancelledJobId: cancelled[0]?.id ?? null,
      };
    });
  }

  const store = readLocalStore();
  store.articleScheduleJobs = store.articleScheduleJobs ?? [];
  const idx = store.articles.findIndex((a) => a.id === input.articleId);
  if (idx < 0) return { ok: false, reason: 'not_found', error: 'Article not found.' };
  const existing = store.articles[idx]!;
  const currentRevision = existing.revision ?? 1;
  if (currentRevision !== input.expectedRevision) {
    return {
      ok: false,
      reason: 'conflict',
      currentRevision,
      error: 'Article changed before cancel. Reload latest state.',
    };
  }

  let cancelledJobId: string | null = null;
  for (const job of store.articleScheduleJobs) {
    if (job.articleId === existing.id && job.status === 'pending') {
      job.status = 'cancelled';
      job.updatedAt = now.toISOString();
      cancelledJobId = job.id;
    }
  }

  const updated: LocalStoreShape['articles'][number] = {
    ...existing,
    revision: currentRevision + 1,
    scheduledSnapshotId: null,
    scheduledAt: null,
    updatedAt: now.toISOString(),
  };
  store.articles[idx] = updated;
  writeLocalStore(store);
  return { ok: true, article: hydrateLocalArticle(store, updated), cancelledJobId };
}

export type WorkerRunResult = {
  published: Array<{
    jobId: string;
    articleId: string;
    publishedSnapshotId: string;
    locale: Locale;
    slug: string;
    previousSlug?: string;
    publishedAt: string;
    queueId: string;
  }>;
  failed: Array<{ jobId: string; articleId: string; error: string }>;
  skipped: number;
};

/**
 * Publishes all due scheduled article snapshots using server clock (`now`), row locking with
 * SKIP LOCKED in PostgreSQL, atomic state transition, and persistent post-commit revalidation queue.
 * Never makes HTTP calls inside the DB transaction.
 */
export async function runDueArticleSchedules(options?: {
  now?: Date;
  workerId?: string;
  _simulateCrashBeforeCommit?: boolean;
}): Promise<WorkerRunResult> {
  const now = options?.now ?? new Date();
  const published: WorkerRunResult['published'] = [];
  const failed: WorkerRunResult['failed'] = [];
  let skipped = 0;

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const dueCandidates = await db
      .select({ id: articleScheduleJobs.id, articleId: articleScheduleJobs.articleId })
      .from(articleScheduleJobs)
      .where(and(eq(articleScheduleJobs.status, 'pending'), lte(articleScheduleJobs.scheduledAt, now)))
      .orderBy(asc(articleScheduleJobs.scheduledAt), asc(articleScheduleJobs.id))
      .limit(50);

    for (const candidate of dueCandidates) {
      await db.transaction(async (tx) => {
        // Lock articles row first with SKIP LOCKED (matches mutation lock order to prevent deadlocks).
        const lockedArticles = await tx
          .select()
          .from(articles)
          .where(eq(articles.id, candidate.articleId))
          .for('update', { skipLocked: true });
        const article = lockedArticles[0];
        if (!article) {
          skipped += 1;
          return;
        }

        const lockedJobs = await tx
          .select()
          .from(articleScheduleJobs)
          .where(eq(articleScheduleJobs.id, candidate.id))
          .for('update', { skipLocked: true });
        const job = lockedJobs[0];
        if (!job || job.status !== 'pending' || job.scheduledAt > now || article.scheduledSnapshotId !== job.snapshotId) {
          skipped += 1;
          return;
        }

        const snapRows = await tx
          .select()
          .from(articleSnapshots)
          .where(eq(articleSnapshots.id, job.snapshotId))
          .limit(1);
        const scheduledSnap = snapRows[0];
        if (!scheduledSnap) {
          await tx
            .update(articleScheduleJobs)
            .set({ status: 'failed', attempts: job.attempts + 1, lastError: 'Snapshot missing', updatedAt: now })
            .where(eq(articleScheduleJobs.id, job.id));
          failed.push({ jobId: job.id, articleId: article.id, error: 'Snapshot missing' });
          return;
        }

        // Check slug collision against other currently published snapshots for this locale
        const colliding = await tx
          .select({ id: articles.id })
          .from(articles)
          .innerJoin(articleSnapshots, eq(articles.publishedSnapshotId, articleSnapshots.id))
          .where(
            and(
              ne(articles.id, article.id),
              eq(articles.locale, scheduledSnap.locale),
              eq(articleSnapshots.slug, scheduledSnap.slug),
            ),
          )
          .limit(1);

        if (colliding.length > 0) {
          const msg = `Published slug "${scheduledSnap.slug}" is already used by another article.`;
          await tx
            .update(articleScheduleJobs)
            .set({ status: 'failed', attempts: job.attempts + 1, lastError: msg, updatedAt: now })
            .where(eq(articleScheduleJobs.id, job.id));
          failed.push({ jobId: job.id, articleId: article.id, error: msg });
          return;
        }

        const prevSnap = article.publishedSnapshotId
          ? (
              await tx
                .select()
                .from(articleSnapshots)
                .where(eq(articleSnapshots.id, article.publishedSnapshotId))
                .limit(1)
            )[0]
          : undefined;
        const previousSlug = prevSnap && prevSnap.slug !== scheduledSnap.slug ? prevSnap.slug : undefined;

        const nextRevision = article.revision + 1;
        const [publishedSnap] = await tx
          .insert(articleSnapshots)
          .values({
            articleId: article.id,
            revision: nextRevision,
            kind: 'published',
            locale: scheduledSnap.locale,
            translationGroupId: scheduledSnap.translationGroupId,
            slug: scheduledSnap.slug,
            title: scheduledSnap.title,
            dek: scheduledSnap.dek,
            categorySlug: scheduledSnap.categorySlug,
            seriesKey: scheduledSnap.seriesKey,
            coverKey: scheduledSnap.coverKey,
            tagSlugs: scheduledSnap.tagSlugs,
            authorId: scheduledSnap.authorId,
            authorName: scheduledSnap.authorName,
            authorRole: scheduledSnap.authorRole,
            reviewerId: scheduledSnap.reviewerId,
            blocksJson: scheduledSnap.blocksJson,
            referencesJson: scheduledSnap.referencesJson,
            relatedServices: scheduledSnap.relatedServices,
            featured: scheduledSnap.featured,
            seoJson: scheduledSnap.seoJson,
            actorId: options?.workerId ?? `scheduler:${job.actorId}`,
            publishedAt: now,
          })
          .returning();

        if (previousSlug) {
          await tx
            .insert(articleSlugRedirects)
            .values({ locale: scheduledSnap.locale, oldSlug: previousSlug, articleId: article.id })
            .onConflictDoNothing();
        }

        // Only update article.status to 'published' if working draft was not modified after scheduling.
        const draftEditedAfterSchedule = article.revision > scheduledSnap.revision;
        await tx
          .update(articles)
          .set({
            publishedSnapshotId: publishedSnap!.id,
            scheduledSnapshotId: null,
            scheduledAt: null,
            publishedAt: now,
            status: draftEditedAfterSchedule ? article.status : 'published',
            revision: nextRevision,
            updatedAt: now,
          })
          .where(eq(articles.id, article.id));

        await tx
          .update(articleScheduleJobs)
          .set({ status: 'published', publishedAt: now, attempts: job.attempts + 1, lastError: null, updatedAt: now })
          .where(eq(articleScheduleJobs.id, job.id));

        const paths = buildArticleRevalidationPaths({
          locale: scheduledSnap.locale,
          slug: scheduledSnap.slug,
          previousSlug,
        });
        const [queueRow] = await tx
          .insert(articleRevalidationQueue)
          .values({
            articleId: article.id,
            operationKey: `schedule:${job.id}`,
            pathsJson: paths,
            status: 'pending',
          })
          .returning();

        if (options?._simulateCrashBeforeCommit) {
          throw new Error('SIMULATED_WORKER_CRASH_BEFORE_COMMIT');
        }

        published.push({
          jobId: job.id,
          articleId: article.id,
          publishedSnapshotId: publishedSnap!.id,
          locale: scheduledSnap.locale,
          slug: scheduledSnap.slug,
          previousSlug,
          publishedAt: now.toISOString(),
          queueId: queueRow!.id,
        });
      });
    }

    return { published, failed, skipped };
  }

  // Local shared JSON store worker (atomic snapshot commit + rollback on simulated crash)
  const store = readLocalStore();
  store.articleSnapshots = store.articleSnapshots ?? [];
  store.articleScheduleJobs = store.articleScheduleJobs ?? [];
  store.articleRevalidationQueue = store.articleRevalidationQueue ?? [];

  const dueJobs = store.articleScheduleJobs
    .filter((j) => j.status === 'pending' && Date.parse(j.scheduledAt) <= now.getTime())
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));

  for (const job of dueJobs) {
    const idx = store.articles.findIndex((a) => a.id === job.articleId);
    if (idx < 0) {
      skipped += 1;
      continue;
    }
    const article = store.articles[idx]!;
    if (article.scheduledSnapshotId !== job.snapshotId) {
      skipped += 1;
      continue;
    }
    const scheduledSnap = store.articleSnapshots.find((s) => s.id === job.snapshotId);
    if (!scheduledSnap) {
      job.status = 'failed';
      job.attempts += 1;
      job.lastError = 'Snapshot missing';
      job.updatedAt = now.toISOString();
      failed.push({ jobId: job.id, articleId: article.id, error: 'Snapshot missing' });
      continue;
    }

    const colliding = store.articles.find((other) => {
      if (other.id === article.id || other.locale !== scheduledSnap.locale || !other.publishedSnapshotId) return false;
      const otherSnap = store.articleSnapshots?.find((s) => s.id === other.publishedSnapshotId);
      return otherSnap?.slug === scheduledSnap.slug;
    });
    if (colliding) {
      const msg = `Published slug "${scheduledSnap.slug}" is already used by another article.`;
      job.status = 'failed';
      job.attempts += 1;
      job.lastError = msg;
      job.updatedAt = now.toISOString();
      failed.push({ jobId: job.id, articleId: article.id, error: msg });
      continue;
    }

    if (options?._simulateCrashBeforeCommit) {
      throw new Error('SIMULATED_WORKER_CRASH_BEFORE_COMMIT');
    }

    const prevSnap = article.publishedSnapshotId
      ? store.articleSnapshots.find((s) => s.id === article.publishedSnapshotId)
      : undefined;
    const previousSlug = prevSnap && prevSnap.slug !== scheduledSnap.slug ? prevSnap.slug : undefined;

    const currentRevision = article.revision ?? 1;
    const nextRevision = currentRevision + 1;
    const publishedSnap: ArticleSnapshotRecord = {
      ...scheduledSnap,
      id: crypto.randomUUID(),
      revision: nextRevision,
      kind: 'published',
      actorId: options?.workerId ?? `scheduler:${job.actorId}`,
      publishedAt: now.toISOString(),
      createdAt: now.toISOString(),
    };
    store.articleSnapshots.push(publishedSnap);

    if (previousSlug && !store.slugRedirects.some((r) => r.locale === scheduledSnap.locale && r.oldSlug === previousSlug)) {
      store.slugRedirects.push({
        id: crypto.randomUUID(),
        locale: scheduledSnap.locale,
        oldSlug: previousSlug,
        articleId: article.id,
      });
    }

    const draftEditedAfterSchedule = currentRevision > scheduledSnap.revision;
    store.articles[idx] = {
      ...article,
      publishedSnapshotId: publishedSnap.id,
      scheduledSnapshotId: null,
      scheduledAt: null,
      publishedAt: now.toISOString(),
      status: draftEditedAfterSchedule ? article.status : 'published',
      revision: nextRevision,
      updatedAt: now.toISOString(),
    };

    job.status = 'published';
    job.publishedAt = now.toISOString();
    job.attempts += 1;
    job.lastError = null;
    job.updatedAt = now.toISOString();

    const opKey = `schedule:${job.id}`;
    let q = store.articleRevalidationQueue.find((x) => x.operationKey === opKey);
    if (!q) {
      q = {
        id: crypto.randomUUID(),
        articleId: article.id,
        operationKey: opKey,
        paths: buildArticleRevalidationPaths({
          locale: scheduledSnap.locale,
          slug: scheduledSnap.slug,
          previousSlug,
        }),
        status: 'pending',
        attempts: 0,
        lastError: null,
        createdAt: now.toISOString(),
        sentAt: null,
      };
      store.articleRevalidationQueue.push(q);
    }

    published.push({
      jobId: job.id,
      articleId: article.id,
      publishedSnapshotId: publishedSnap.id,
      locale: scheduledSnap.locale,
      slug: scheduledSnap.slug,
      previousSlug,
      publishedAt: now.toISOString(),
      queueId: q.id,
    });
  }

  writeLocalStore(store);
  return { published, failed, skipped };
}

export async function listArticleRevalidationQueue(
  status?: ArticleRevalidationQueueRecord['status'],
): Promise<ArticleRevalidationQueueRecord[]> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db
      .select()
      .from(articleRevalidationQueue)
      .where(status ? eq(articleRevalidationQueue.status, status) : undefined)
      .orderBy(asc(articleRevalidationQueue.createdAt))
      .limit(100);
    return rows.map((q) => ({
      id: q.id,
      articleId: q.articleId,
      operationKey: q.operationKey,
      paths: q.pathsJson ?? [],
      status: q.status as ArticleRevalidationQueueRecord['status'],
      attempts: q.attempts,
      lastError: q.lastError ?? null,
      createdAt: q.createdAt.toISOString(),
      sentAt: q.sentAt ? q.sentAt.toISOString() : null,
    }));
  }

  const store = readLocalStore();
  return (store.articleRevalidationQueue ?? []).filter((q) => (!status ? true : q.status === status));
}

/**
 * Post-commit revalidation dispatcher: reads pending/failed rows from the persistent outbox and
 * retries HTTP invalidation idempotently without ever re-publishing or altering `publishedAt`.
 */
export async function flushArticleRevalidationQueue(
  revalidateFn: (paths: string[]) => Promise<{ ok: boolean; error?: string }>,
): Promise<{ sent: number; failed: number }> {
  const now = new Date();
  let sent = 0;
  let failed = 0;

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const pending = await db
      .select()
      .from(articleRevalidationQueue)
      .where(inArray(articleRevalidationQueue.status, ['pending', 'failed']))
      .orderBy(asc(articleRevalidationQueue.createdAt))
      .limit(50);

    for (const item of pending) {
      const outcome = await revalidateFn(item.pathsJson ?? []);
      if (outcome.ok) {
        await db
          .update(articleRevalidationQueue)
          .set({ status: 'sent', attempts: item.attempts + 1, lastError: null, sentAt: now })
          .where(eq(articleRevalidationQueue.id, item.id));
        sent += 1;
      } else {
        await db
          .update(articleRevalidationQueue)
          .set({
            status: 'failed',
            attempts: item.attempts + 1,
            lastError: (outcome.error ?? 'Revalidation failed').slice(0, 400),
          })
          .where(eq(articleRevalidationQueue.id, item.id));
        failed += 1;
      }
    }
    return { sent, failed };
  }

  const store = readLocalStore();
  const queue = store.articleRevalidationQueue ?? [];
  const pending = queue.filter((q) => q.status === 'pending' || q.status === 'failed');

  for (const item of pending) {
    const outcome = await revalidateFn(item.paths);
    item.attempts += 1;
    if (outcome.ok) {
      item.status = 'sent';
      item.lastError = null;
      item.sentAt = now.toISOString();
      sent += 1;
    } else {
      item.status = 'failed';
      item.lastError = (outcome.error ?? 'Revalidation failed').slice(0, 400);
      failed += 1;
    }
  }
  writeLocalStore(store);
  return { sent, failed };
}

export async function createInquiryRecord(input: {
  name: string;
  email: string;
  description: string;
  services?: string[];
  company?: string;
  budgetRange?: string;
  timeline?: string;
  locale: Locale;
  consent: boolean;
  idempotencyKey?: string;
}): Promise<{ inquiry: InquiryRecord; deduplicated: boolean }> {
  const key = input.idempotencyKey?.trim() || null;

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    if (key) {
      const existing = await db
        .select()
        .from(inquiries)
        .where(eq(inquiries.idempotencyKey, key))
        .limit(1);
      if (existing[0]) {
        const r = existing[0];
        return {
          deduplicated: true,
          inquiry: {
            id: r.id,
            name: r.name,
            email: r.email,
            description: r.description,
            services: r.services ?? [],
            company: r.company,
            budgetRange: r.budgetRange,
            timeline: r.timeline,
            locale: r.locale,
            consent: r.consent,
            status: r.status,
            internalNotes: r.internalNotes,
            idempotencyKey: r.idempotencyKey,
            submittedAt: r.submittedAt.toISOString(),
          },
        };
      }
    }

    const [inserted] = await db
      .insert(inquiries)
      .values({
        name: input.name,
        email: input.email,
        description: input.description,
        services: input.services ?? [],
        company: input.company ?? null,
        budgetRange: input.budgetRange ?? null,
        timeline: input.timeline ?? null,
        locale: input.locale,
        consent: input.consent,
        status: 'new',
        idempotencyKey: key,
      })
      .returning();

    const r = inserted!;
    return {
      deduplicated: false,
      inquiry: {
        id: r.id,
        name: r.name,
        email: r.email,
        description: r.description,
        services: r.services ?? [],
        company: r.company,
        budgetRange: r.budgetRange,
        timeline: r.timeline,
        locale: r.locale,
        consent: r.consent,
        status: r.status,
        internalNotes: r.internalNotes,
        idempotencyKey: r.idempotencyKey,
        submittedAt: r.submittedAt.toISOString(),
      },
    };
  }

  const store = readLocalStore();
  if (key) {
    const existing = store.inquiries.find((i) => i.idempotencyKey === key);
    if (existing) {
      return { inquiry: existing, deduplicated: true };
    }
  }

  const created: InquiryRecord = {
    id: crypto.randomUUID(),
    name: input.name,
    email: input.email,
    description: input.description,
    services: input.services ?? [],
    company: input.company ?? null,
    budgetRange: input.budgetRange ?? null,
    timeline: input.timeline ?? null,
    locale: input.locale,
    consent: input.consent,
    status: 'new',
    internalNotes: null,
    idempotencyKey: key,
    submittedAt: new Date().toISOString(),
  };
  store.inquiries.unshift(created);
  writeLocalStore(store);
  return { inquiry: created, deduplicated: false };
}

export async function listInquiries(): Promise<InquiryRecord[]> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db.select().from(inquiries).orderBy(desc(inquiries.submittedAt));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      description: r.description,
      services: r.services ?? [],
      company: r.company,
      budgetRange: r.budgetRange,
      timeline: r.timeline,
      locale: r.locale,
      consent: r.consent,
      status: r.status,
      internalNotes: r.internalNotes,
      idempotencyKey: r.idempotencyKey,
      submittedAt: r.submittedAt.toISOString(),
    }));
  }
  return readLocalStore().inquiries;
}

export async function updateInquiryStatus(
  id: string,
  input: { status: InquiryStatus; internalNotes?: string | null },
): Promise<InquiryRecord | null> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const [r] = await db
      .update(inquiries)
      .set({ status: input.status, internalNotes: input.internalNotes ?? null })
      .where(eq(inquiries.id, id))
      .returning();
    if (!r) return null;
    return {
      id: r.id,
      name: r.name,
      email: r.email,
      description: r.description,
      services: r.services ?? [],
      company: r.company,
      budgetRange: r.budgetRange,
      timeline: r.timeline,
      locale: r.locale,
      consent: r.consent,
      status: r.status,
      internalNotes: r.internalNotes,
      idempotencyKey: r.idempotencyKey,
      submittedAt: r.submittedAt.toISOString(),
    };
  }
  const store = readLocalStore();
  const idx = store.inquiries.findIndex((i) => i.id === id);
  if (idx < 0) return null;
  const updated: InquiryRecord = {
    ...store.inquiries[idx]!,
    status: input.status,
    internalNotes: input.internalNotes ?? store.inquiries[idx]!.internalNotes,
  };
  store.inquiries[idx] = updated;
  writeLocalStore(store);
  return updated;
}

const GA4_ID_RE = /^G-[A-Z0-9]{6,14}$/i;
const GTM_ID_RE = /^GTM-[A-Z0-9]{5,12}$/i;
const META_PIXEL_ID_RE = /^\d{8,20}$/;

const DEFAULT_TRACKING_SETTINGS: TrackingSettings = {
  enabled: true,
  ga4MeasurementId: '',
  gtmContainerId: '',
  metaPixelId: '',
  updatedAt: '2026-11-22T00:00:00.000Z',
};

export function validateTrackingInput(input: {
  enabled?: boolean;
  ga4MeasurementId?: string;
  gtmContainerId?: string;
  metaPixelId?: string;
}): TrackingSettings {
  const ga4 = (input.ga4MeasurementId ?? '').trim().toUpperCase();
  const gtm = (input.gtmContainerId ?? '').trim().toUpperCase();
  const meta = (input.metaPixelId ?? '').trim();

  if (ga4 && !GA4_ID_RE.test(ga4)) {
    throw new Error('Invalid GA4 Measurement ID. Expected format like G-XXXXXXXXXX.');
  }
  if (gtm && !GTM_ID_RE.test(gtm)) {
    throw new Error('Invalid Google Tag Manager ID. Expected format like GTM-XXXXXXX.');
  }
  if (meta && !META_PIXEL_ID_RE.test(meta)) {
    throw new Error('Invalid Meta Pixel ID. Expected 8 to 20 digits only.');
  }

  return {
    enabled: input.enabled ?? true,
    ga4MeasurementId: ga4,
    gtmContainerId: gtm,
    metaPixelId: meta,
    updatedAt: new Date().toISOString(),
  };
}

export async function getTrackingSettings(): Promise<TrackingSettings> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, 'tracking'))
      .limit(1);
    const val = rows[0]?.valueJson as Partial<TrackingSettings> | undefined;
    if (!val) return DEFAULT_TRACKING_SETTINGS;
    return {
      enabled: typeof val.enabled === 'boolean' ? val.enabled : true,
      ga4MeasurementId: typeof val.ga4MeasurementId === 'string' ? val.ga4MeasurementId : '',
      gtmContainerId: typeof val.gtmContainerId === 'string' ? val.gtmContainerId : '',
      metaPixelId: typeof val.metaPixelId === 'string' ? val.metaPixelId : '',
      updatedAt: rows[0]!.updatedAt.toISOString(),
    };
  }

  const store = readLocalStore();
  return store.tracking ?? DEFAULT_TRACKING_SETTINGS;
}

export async function saveTrackingSettings(
  input: {
    enabled?: boolean;
    ga4MeasurementId?: string;
    gtmContainerId?: string;
    metaPixelId?: string;
  },
  updatedBy?: string,
): Promise<TrackingSettings> {
  const validated = validateTrackingInput(input);

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const now = new Date();
    await db
      .insert(siteSettings)
      .values({
        key: 'tracking',
        valueJson: validated,
        updatedBy: updatedBy ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: {
          valueJson: validated,
          updatedBy: updatedBy ?? null,
          updatedAt: now,
        },
      });
    return { ...validated, updatedAt: now.toISOString() };
  }

  const store = readLocalStore();
  store.tracking = validated;
  writeLocalStore(store);
  return validated;
}

/* ===========================================================================================
 * Public site settings (implementation plan 05, phase 02)
 * Draft + revision + published pointer in `site_settings` ('public-site:v1'), immutable snapshots
 * in `site_settings_versions`, audit in `site_settings_audit`. The public site reads only the
 * published snapshot. Writes use compare-and-swap on the revision and an idempotent operationId.
 * ========================================================================================= */

export const PUBLIC_SETTINGS_NAMESPACE = 'public-site:v1';

export type SettingsSyncStatus = 'pending' | 'synced' | 'failed';

export type PublicSettingsVersionRecord = {
  id: string;
  versionNo: number;
  overrides: PublicSettingsOverrides;
  kind: 'publish' | 'restore';
  restoredFrom: string | null;
  actorId: string;
  operationId: string;
  syncStatus: SettingsSyncStatus;
  syncAttempts: number;
  lastSyncError: string | null;
  syncedAt: string | null;
  createdAt: string;
};

export type PublicSettingsPointer = {
  draft: unknown;
  revision: number;
  publishedVersionId: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
};

export type PublicSettingsDraft = {
  overrides: PublicSettingsOverrides;
  revision: number;
  publishedVersionId: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
};

export type PublishedPublicSettings = {
  overrides: PublicSettingsOverrides;
  version: PublicSettingsVersionRecord | null;
};

export type SettingsAuditAction = 'save_draft' | 'publish' | 'restore' | 'sync' | 'sync_alert' | 'denied';
export type SettingsAuditResult = 'ok' | 'conflict' | 'error' | 'denied' | 'replayed';

export type SettingsAuditRecord = {
  id: string;
  actorId: string;
  action: SettingsAuditAction;
  result: SettingsAuditResult;
  fields: string[];
  versionId: string | null;
  revision: number | null;
  correlationId: string | null;
  createdAt: string;
};

export type SettingsMutation<T> =
  | { ok: true; value: T; replayed?: boolean }
  | { ok: false; reason: 'conflict'; currentRevision: number }
  | { ok: false; reason: 'not_found' };

type MutationContext = { actorId: string; correlationId?: string };

const EMPTY_POINTER: PublicSettingsPointer = {
  draft: {},
  revision: 0,
  publishedVersionId: null,
  updatedAt: null,
  updatedBy: null,
};

function toPointer(value: unknown): PublicSettingsPointer {
  if (!value || typeof value !== 'object') return { ...EMPTY_POINTER };
  const v = value as Partial<PublicSettingsPointer>;
  return {
    draft: v.draft ?? {},
    revision: typeof v.revision === 'number' && Number.isInteger(v.revision) ? v.revision : 0,
    publishedVersionId: typeof v.publishedVersionId === 'string' ? v.publishedVersionId : null,
    updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : null,
    updatedBy: typeof v.updatedBy === 'string' ? v.updatedBy : null,
  };
}

function toDraft(pointer: PublicSettingsPointer): PublicSettingsDraft {
  return {
    overrides: parseStoredOverrides(pointer.draft),
    revision: pointer.revision,
    publishedVersionId: pointer.publishedVersionId,
    updatedAt: pointer.updatedAt,
    updatedBy: pointer.updatedBy,
  };
}

function changedFields(before: PublicSettingsOverrides, after: PublicSettingsOverrides): string[] {
  return diffResolvedSettings(resolvePublicSettings(before), resolvePublicSettings(after)).map((d) => d.field);
}

function versionFromRow(row: typeof siteSettingsVersions.$inferSelect): PublicSettingsVersionRecord {
  return {
    id: row.id,
    versionNo: row.versionNo,
    overrides: parseStoredOverrides(row.overridesJson),
    kind: row.kind === 'restore' ? 'restore' : 'publish',
    restoredFrom: row.restoredFrom,
    actorId: row.actorId,
    operationId: row.operationId,
    syncStatus: (row.syncStatus as SettingsSyncStatus) ?? 'pending',
    syncAttempts: row.syncAttempts,
    lastSyncError: row.lastSyncError,
    syncedAt: row.syncedAt ? row.syncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function auditFromRow(row: typeof siteSettingsAudit.$inferSelect): SettingsAuditRecord {
  return {
    id: row.id,
    actorId: row.actorId,
    action: row.action as SettingsAuditAction,
    result: row.result as SettingsAuditResult,
    fields: row.fieldsJson ?? [],
    versionId: row.versionId,
    revision: row.revision,
    correlationId: row.correlationId,
    createdAt: row.createdAt.toISOString(),
  };
}

function localAudit(
  store: LocalStoreShape,
  entry: Omit<SettingsAuditRecord, 'id' | 'createdAt'>,
): void {
  store.publicSettingsAudit = store.publicSettingsAudit ?? [];
  store.publicSettingsAudit.unshift({ ...entry, id: crypto.randomUUID(), createdAt: new Date().toISOString() });
  // Local development store only: keep it bounded.
  store.publicSettingsAudit = store.publicSettingsAudit.slice(0, 500);
}

/** @internal */
export type PgTx = Parameters<Parameters<ReturnType<typeof getPostgresDb>['transaction']>[0]>[0];

async function lockPointer(tx: PgTx): Promise<PublicSettingsPointer> {
  await tx
    .insert(siteSettings)
    .values({ key: PUBLIC_SETTINGS_NAMESPACE, valueJson: EMPTY_POINTER })
    .onConflictDoNothing();
  const rows = await tx
    .select()
    .from(siteSettings)
    .where(eq(siteSettings.key, PUBLIC_SETTINGS_NAMESPACE))
    .for('update');
  return toPointer(rows[0]?.valueJson);
}

async function writePointer(tx: PgTx, pointer: PublicSettingsPointer, actorId: string): Promise<void> {
  await tx
    .update(siteSettings)
    .set({ valueJson: pointer, updatedBy: actorId, updatedAt: new Date() })
    .where(eq(siteSettings.key, PUBLIC_SETTINGS_NAMESPACE));
}

async function pgAudit(tx: PgTx | ReturnType<typeof getPostgresDb>, entry: Omit<SettingsAuditRecord, 'id' | 'createdAt'>) {
  await tx.insert(siteSettingsAudit).values({
    namespace: PUBLIC_SETTINGS_NAMESPACE,
    actorId: entry.actorId,
    action: entry.action,
    result: entry.result,
    fieldsJson: entry.fields,
    versionId: entry.versionId,
    revision: entry.revision,
    correlationId: entry.correlationId,
  });
}

/** Published snapshot for the public site. No row or no published version means defaults. */
export async function readPublishedSettings(): Promise<PublishedPublicSettings> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db.select().from(siteSettings).where(eq(siteSettings.key, PUBLIC_SETTINGS_NAMESPACE)).limit(1);
    const pointer = toPointer(rows[0]?.valueJson);
    if (!pointer.publishedVersionId) return { overrides: {}, version: null };
    const v = await db.select().from(siteSettingsVersions).where(eq(siteSettingsVersions.id, pointer.publishedVersionId)).limit(1);
    if (!v[0]) return { overrides: {}, version: null };
    const version = versionFromRow(v[0]);
    return { overrides: version.overrides, version };
  }
  const store = readLocalStore();
  const pointer = toPointer(store.publicSettings);
  const version = store.publicSettingsVersions?.find((v) => v.id === pointer.publishedVersionId) ?? null;
  return version
    ? { overrides: parseStoredOverrides(version.overrides), version }
    : { overrides: {}, version: null };
}

export async function readSettingsDraft(): Promise<PublicSettingsDraft> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db.select().from(siteSettings).where(eq(siteSettings.key, PUBLIC_SETTINGS_NAMESPACE)).limit(1);
    return toDraft(toPointer(rows[0]?.valueJson));
  }
  return toDraft(toPointer(readLocalStore().publicSettings));
}

export async function saveSettingsDraft(
  patch: PublicSettingsPatch,
  expectedRevision: number,
  ctx: MutationContext,
): Promise<SettingsMutation<PublicSettingsDraft>> {
  const now = new Date().toISOString();

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    return db.transaction(async (tx) => {
      const pointer = await lockPointer(tx);
      if (pointer.revision !== expectedRevision) {
        await pgAudit(tx, { actorId: ctx.actorId, action: 'save_draft', result: 'conflict', fields: [], versionId: null, revision: pointer.revision, correlationId: ctx.correlationId ?? null });
        return { ok: false as const, reason: 'conflict' as const, currentRevision: pointer.revision };
      }
      const before = parseStoredOverrides(pointer.draft);
      const after = applySettingsPatch(before, patch);
      const next: PublicSettingsPointer = { ...pointer, draft: after, revision: pointer.revision + 1, updatedAt: now, updatedBy: ctx.actorId };
      await writePointer(tx, next, ctx.actorId);
      await pgAudit(tx, { actorId: ctx.actorId, action: 'save_draft', result: 'ok', fields: changedFields(before, after), versionId: null, revision: next.revision, correlationId: ctx.correlationId ?? null });
      return { ok: true as const, value: toDraft(next) };
    });
  }

  const store = readLocalStore();
  const pointer = toPointer(store.publicSettings);
  if (pointer.revision !== expectedRevision) {
    localAudit(store, { actorId: ctx.actorId, action: 'save_draft', result: 'conflict', fields: [], versionId: null, revision: pointer.revision, correlationId: ctx.correlationId ?? null });
    writeLocalStore(store);
    return { ok: false, reason: 'conflict', currentRevision: pointer.revision };
  }
  const before = parseStoredOverrides(pointer.draft);
  const after = applySettingsPatch(before, patch);
  const next: PublicSettingsPointer = { ...pointer, draft: after, revision: pointer.revision + 1, updatedAt: now, updatedBy: ctx.actorId };
  store.publicSettings = next;
  localAudit(store, { actorId: ctx.actorId, action: 'save_draft', result: 'ok', fields: changedFields(before, after), versionId: null, revision: next.revision, correlationId: ctx.correlationId ?? null });
  writeLocalStore(store);
  return { ok: true, value: toDraft(next) };
}

type SnapshotInput = {
  kind: 'publish' | 'restore';
  overrides: PublicSettingsOverrides;
  restoredFrom: string | null;
};

/**
 * Shared publish/restore transaction: validates the snapshot strictly (a corrupt draft aborts
 * before anything is written), replays an existing operationId, enforces the revision, writes the
 * immutable version, moves the published pointer and records the audit, all or nothing.
 */
async function commitSnapshot(
  expectedRevision: number,
  operationId: string,
  ctx: MutationContext,
  build: (pointer: PublicSettingsPointer) => SnapshotInput | null,
): Promise<SettingsMutation<PublicSettingsVersionRecord>> {
  const now = new Date();

  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    return db.transaction(async (tx) => {
      const pointer = await lockPointer(tx);
      const existing = await tx
        .select()
        .from(siteSettingsVersions)
        .where(and(eq(siteSettingsVersions.namespace, PUBLIC_SETTINGS_NAMESPACE), eq(siteSettingsVersions.operationId, operationId)))
        .limit(1);
      if (existing[0]) {
        const version = versionFromRow(existing[0]);
        await pgAudit(tx, { actorId: ctx.actorId, action: version.kind, result: 'replayed', fields: [], versionId: version.id, revision: pointer.revision, correlationId: ctx.correlationId ?? null });
        return { ok: true as const, value: version, replayed: true };
      }
      if (pointer.revision !== expectedRevision) {
        return { ok: false as const, reason: 'conflict' as const, currentRevision: pointer.revision };
      }
      const input = build(pointer);
      if (!input) return { ok: false as const, reason: 'not_found' as const };
      const snapshot = publicSettingsOverridesSchema.parse(input.overrides) as PublicSettingsOverrides;
      const previous = pointer.publishedVersionId
        ? (await tx.select().from(siteSettingsVersions).where(eq(siteSettingsVersions.id, pointer.publishedVersionId)).limit(1))[0]
        : undefined;
      const [{ value: maxNo } = { value: 0 }] = await tx
        .select({ value: max(siteSettingsVersions.versionNo) })
        .from(siteSettingsVersions)
        .where(eq(siteSettingsVersions.namespace, PUBLIC_SETTINGS_NAMESPACE));
      const [row] = await tx
        .insert(siteSettingsVersions)
        .values({
          namespace: PUBLIC_SETTINGS_NAMESPACE,
          versionNo: (maxNo ?? 0) + 1,
          overridesJson: snapshot,
          kind: input.kind,
          restoredFrom: input.restoredFrom,
          actorId: ctx.actorId,
          operationId,
          syncStatus: 'pending',
          createdAt: now,
        })
        .returning();
      const next: PublicSettingsPointer = {
        ...pointer,
        draft: input.kind === 'restore' ? snapshot : pointer.draft,
        revision: pointer.revision + 1,
        publishedVersionId: row!.id,
        updatedAt: now.toISOString(),
        updatedBy: ctx.actorId,
      };
      await writePointer(tx, next, ctx.actorId);
      const version = versionFromRow(row!);
      await pgAudit(tx, {
        actorId: ctx.actorId,
        action: input.kind,
        result: 'ok',
        fields: changedFields(previous ? parseStoredOverrides(previous.overridesJson) : {}, snapshot),
        versionId: version.id,
        revision: next.revision,
        correlationId: ctx.correlationId ?? null,
      });
      return { ok: true as const, value: version };
    });
  }

  const store = readLocalStore();
  const pointer = toPointer(store.publicSettings);
  store.publicSettingsVersions = store.publicSettingsVersions ?? [];
  const existing = store.publicSettingsVersions.find((v) => v.operationId === operationId);
  if (existing) {
    localAudit(store, { actorId: ctx.actorId, action: existing.kind, result: 'replayed', fields: [], versionId: existing.id, revision: pointer.revision, correlationId: ctx.correlationId ?? null });
    writeLocalStore(store);
    return { ok: true, value: existing, replayed: true };
  }
  if (pointer.revision !== expectedRevision) {
    return { ok: false, reason: 'conflict', currentRevision: pointer.revision };
  }
  const input = build(pointer);
  if (!input) return { ok: false, reason: 'not_found' };
  const snapshot = publicSettingsOverridesSchema.parse(input.overrides) as PublicSettingsOverrides;
  const previous = store.publicSettingsVersions.find((v) => v.id === pointer.publishedVersionId);
  const versionNo = store.publicSettingsVersions.reduce((m, v) => Math.max(m, v.versionNo), 0) + 1;
  const version: PublicSettingsVersionRecord = {
    id: crypto.randomUUID(),
    versionNo,
    overrides: snapshot,
    kind: input.kind,
    restoredFrom: input.restoredFrom,
    actorId: ctx.actorId,
    operationId,
    syncStatus: 'pending',
    syncAttempts: 0,
    lastSyncError: null,
    syncedAt: null,
    createdAt: now.toISOString(),
  };
  store.publicSettingsVersions.unshift(version);
  store.publicSettings = {
    ...pointer,
    draft: input.kind === 'restore' ? snapshot : pointer.draft,
    revision: pointer.revision + 1,
    publishedVersionId: version.id,
    updatedAt: now.toISOString(),
    updatedBy: ctx.actorId,
  };
  localAudit(store, {
    actorId: ctx.actorId,
    action: input.kind,
    result: 'ok',
    fields: changedFields(previous ? parseStoredOverrides(previous.overrides) : {}, snapshot),
    versionId: version.id,
    revision: pointer.revision + 1,
    correlationId: ctx.correlationId ?? null,
  });
  writeLocalStore(store);
  return { ok: true, value: version };
}

/** Publishes the current draft as a new immutable version. Same operationId → same version. */
export async function publishSettings(
  expectedRevision: number,
  operationId: string,
  ctx: MutationContext,
): Promise<SettingsMutation<PublicSettingsVersionRecord>> {
  return commitSnapshot(expectedRevision, operationId, ctx, (pointer) => ({
    kind: 'publish',
    overrides: pointer.draft as PublicSettingsOverrides,
    restoredFrom: null,
  }));
}

/**
 * Restores an earlier version (or the built-in defaults when versionId is 'defaults') by writing it
 * as a new version and resetting the draft to it. History is never rewritten.
 */
export async function restoreSettings(
  versionId: string,
  expectedRevision: number,
  operationId: string,
  ctx: MutationContext,
): Promise<SettingsMutation<PublicSettingsVersionRecord>> {
  let source: PublicSettingsVersionRecord | null = null;
  if (versionId !== 'defaults') {
    source = await getSettingsVersion(versionId);
    if (!source) return { ok: false, reason: 'not_found' };
  }
  return commitSnapshot(expectedRevision, operationId, ctx, () => ({
    kind: 'restore',
    overrides: source ? source.overrides : {},
    restoredFrom: source ? source.id : null,
  }));
}

export async function getSettingsVersion(versionId: string): Promise<PublicSettingsVersionRecord | null> {
  if (!/^[0-9a-f-]{36}$/i.test(versionId)) return null;
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db.select().from(siteSettingsVersions).where(eq(siteSettingsVersions.id, versionId)).limit(1);
    return rows[0] ? versionFromRow(rows[0]) : null;
  }
  return readLocalStore().publicSettingsVersions?.find((v) => v.id === versionId) ?? null;
}

export async function listSettingsVersions(limit = 20): Promise<PublicSettingsVersionRecord[]> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db
      .select()
      .from(siteSettingsVersions)
      .where(eq(siteSettingsVersions.namespace, PUBLIC_SETTINGS_NAMESPACE))
      .orderBy(desc(siteSettingsVersions.versionNo))
      .limit(limit);
    return rows.map(versionFromRow);
  }
  return (readLocalStore().publicSettingsVersions ?? []).slice().sort((a, b) => b.versionNo - a.versionNo).slice(0, limit);
}

/** Records the outcome of a revalidation call for a version; attempts accumulate for retries. */
export async function markSettingsVersionSync(
  versionId: string,
  outcome: { ok: boolean; error?: string },
  ctx: MutationContext,
): Promise<PublicSettingsVersionRecord | null> {
  const status: SettingsSyncStatus = outcome.ok ? 'synced' : 'failed';
  const error = outcome.ok ? null : (outcome.error ?? 'Revalidation failed').slice(0, 500);
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    return db.transaction(async (tx) => {
      const rows = await tx.select().from(siteSettingsVersions).where(eq(siteSettingsVersions.id, versionId)).for('update');
      if (!rows[0]) return null;
      const [row] = await tx
        .update(siteSettingsVersions)
        .set({ syncStatus: status, syncAttempts: rows[0].syncAttempts + 1, lastSyncError: error, syncedAt: outcome.ok ? new Date() : rows[0].syncedAt })
        .where(eq(siteSettingsVersions.id, versionId))
        .returning();
      await pgAudit(tx, { actorId: ctx.actorId, action: 'sync', result: outcome.ok ? 'ok' : 'error', fields: [], versionId, revision: null, correlationId: ctx.correlationId ?? null });
      return versionFromRow(row!);
    });
  }
  const store = readLocalStore();
  const v = store.publicSettingsVersions?.find((x) => x.id === versionId);
  if (!v) return null;
  v.syncStatus = status;
  v.syncAttempts += 1;
  v.lastSyncError = error;
  if (outcome.ok) v.syncedAt = new Date().toISOString();
  localAudit(store, { actorId: ctx.actorId, action: 'sync', result: outcome.ok ? 'ok' : 'error', fields: [], versionId, revision: null, correlationId: ctx.correlationId ?? null });
  writeLocalStore(store);
  return v;
}

export async function recordSettingsAudit(entry: Omit<SettingsAuditRecord, 'id' | 'createdAt'>): Promise<void> {
  if (hasDatabaseUrl()) {
    await pgAudit(getPostgresDb(), entry);
    return;
  }
  const store = readLocalStore();
  localAudit(store, entry);
  writeLocalStore(store);
}

export async function listSettingsAudit(limit = 50): Promise<SettingsAuditRecord[]> {
  if (hasDatabaseUrl()) {
    const db = getPostgresDb();
    const rows = await db
      .select()
      .from(siteSettingsAudit)
      .where(eq(siteSettingsAudit.namespace, PUBLIC_SETTINGS_NAMESPACE))
      .orderBy(desc(siteSettingsAudit.createdAt))
      .limit(limit);
    return rows.map(auditFromRow);
  }
  return (readLocalStore().publicSettingsAudit ?? []).slice(0, limit);
}
