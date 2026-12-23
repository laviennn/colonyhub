import crypto from 'node:crypto';
import { and, desc, eq, gt, inArray, lt, ne, sql } from 'drizzle-orm';
import { hashPassword, hashToken, verifyPassword } from './auth';
import { getPostgresDb, hasDatabaseUrl } from './client';
import {
  activeLocalSuperadmins,
  hydrateLocalUser,
  hydratePostgresUser,
  isUuid,
  legacyRoleFor,
  listRoles,
  lockActiveSuperadmins,
  readLocalStore,
  writeAccountAudit,
  writeLocalStore,
  type UserRecord,
  type UserStatus,
} from './repository';
import { rateLimits, sessions, users } from './schema';

/**
 * Admin accounts, passwords and sessions, on Postgres or on the local JSON store.
 * The JSON branches stay synchronous between read and write, so they cannot interleave.
 */

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type SessionRecord = {
  id: string;
  deviceLabel: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  current: boolean;
};

// Without 0/O and 1/l/I: the password is often read from one screen and typed on another.
const TEMPORARY_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function generateTemporaryPassword(): string {
  return Array.from(
    { length: 16 },
    () => TEMPORARY_PASSWORD_ALPHABET[crypto.randomInt(TEMPORARY_PASSWORD_ALPHABET.length)],
  ).join('');
}

/** verifyPassword rejects this format, so neither this code nor an older deployment accepts it. */
function unusablePasswordHash(): string {
  return `disabled:${crypto.randomUUID()}`;
}

function isWeakPassword(password: string, email: string): boolean {
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) return true;
  const lower = password.toLowerCase();
  const localPart = email.toLowerCase().split('@')[0]!;
  // One or two letters would match almost any password.
  return lower.includes('colonyhub') || (localPart.length >= 3 && lower.includes(localPart));
}

export async function createUserAccount(
  input: { email: string; displayName: string; roleId: string },
  actorEmail: string,
): Promise<
  | { ok: true; user: UserRecord; temporaryPassword: string }
  | { ok: false; reason: 'email_taken' | 'role_not_found' }
> {
  const email = input.email.trim().toLowerCase();
  const displayName = input.displayName.trim();
  const role = (await listRoles()).find((r) => r.id === input.roleId);
  if (!role) return { ok: false, reason: 'role_not_found' };

  const temporaryPassword = generateTemporaryPassword();
  const account = {
    email,
    displayName,
    role: legacyRoleFor(role.slug),
    roleId: role.id,
    passwordHash: hashPassword(temporaryPassword),
    mfaEnabled: false,
    status: 'active' as const,
    mustChangePassword: true,
  };

  if (hasDatabaseUrl()) {
    const created = await getPostgresDb().transaction(async (tx) => {
      const [row] = await tx
        .insert(users)
        .values(account)
        .onConflictDoNothing({ target: users.email })
        .returning();
      if (row) {
        await writeAccountAudit(tx, {
          actor: { email: actorEmail },
          action: 'account.create',
          userId: row.id,
          fields: ['email', 'display_name', 'role_id'],
        });
      }
      return row;
    });
    if (!created) return { ok: false, reason: 'email_taken' };
    return { ok: true, user: await hydratePostgresUser(created), temporaryPassword };
  }

  const store = readLocalStore();
  if (store.users.some((u) => u.email.toLowerCase() === email)) {
    return { ok: false, reason: 'email_taken' };
  }
  const row = { ...account, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  store.users.push(row);
  writeLocalStore(store);
  return { ok: true, user: hydrateLocalUser(store, row), temporaryPassword };
}

/** Refused for a disabled account: a working password would open it to a deployment without `status`. */
export async function resetUserPassword(
  userId: string,
  actorEmail: string,
): Promise<{ ok: true; temporaryPassword: string } | { ok: false; reason: 'not_found' | 'disabled' }> {
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = hashPassword(temporaryPassword);

  if (hasDatabaseUrl()) {
    if (!isUuid(userId)) return { ok: false, reason: 'not_found' };
    return getPostgresDb().transaction(async (tx) => {
      const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('no key update');
      if (!user) return { ok: false, reason: 'not_found' } as const;
      if (user.status === 'disabled') return { ok: false, reason: 'disabled' } as const;
      const now = new Date();
      await tx
        .update(users)
        .set({ passwordHash, mustChangePassword: true, passwordChangedAt: now, updatedAt: now })
        .where(eq(users.id, userId));
      await tx.delete(sessions).where(eq(sessions.userId, userId));
      await writeAccountAudit(tx, {
        actor: { email: actorEmail },
        action: 'account.reset_password',
        userId,
        fields: ['password'],
      });
      return { ok: true, temporaryPassword } as const;
    });
  }

  const store = readLocalStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return { ok: false, reason: 'not_found' };
  if (user.status === 'disabled') return { ok: false, reason: 'disabled' };
  Object.assign(user, { passwordHash, mustChangePassword: true, passwordChangedAt: new Date().toISOString() });
  store.sessions = store.sessions.filter((s) => s.userId !== userId);
  writeLocalStore(store);
  return { ok: true, temporaryPassword };
}

export async function changeOwnPassword(input: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  currentToken: string;
}): Promise<
  | { ok: true; revokedSessions: number }
  | { ok: false; reason: 'wrong_password' | 'weak_password' | 'same_password' }
> {
  const { userId, currentPassword, newPassword, currentToken } = input;
  const refusal = (user: { email: string; passwordHash: string; status?: UserStatus } | undefined) => {
    if (!user || user.status === 'disabled' || !verifyPassword(currentPassword, user.passwordHash)) {
      return 'wrong_password' as const;
    }
    if (newPassword === currentPassword) return 'same_password' as const;
    return isWeakPassword(newPassword, user.email) ? ('weak_password' as const) : null;
  };

  if (hasDatabaseUrl()) {
    if (!isUuid(userId)) return { ok: false, reason: 'wrong_password' };
    return getPostgresDb().transaction(async (tx) => {
      const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('no key update');
      const reason = refusal(user);
      if (reason) return { ok: false, reason } as const;
      const now = new Date();
      await tx
        .update(users)
        .set({
          passwordHash: hashPassword(newPassword),
          mustChangePassword: false,
          passwordChangedAt: now,
          updatedAt: now,
        })
        .where(eq(users.id, userId));
      const ended = await tx
        .delete(sessions)
        .where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, hashToken(currentToken))))
        .returning({ expiresAt: sessions.expiresAt });
      await writeAccountAudit(tx, {
        actor: { id: userId },
        action: 'account.change_password',
        userId,
        fields: ['password'],
      });
      return { ok: true, revokedSessions: ended.filter((s) => s.expiresAt > now).length } as const;
    });
  }

  const store = readLocalStore();
  const user = store.users.find((u) => u.id === userId);
  const reason = refusal(user);
  if (reason || !user) return { ok: false, reason: reason ?? 'wrong_password' };
  Object.assign(user, {
    passwordHash: hashPassword(newPassword),
    mustChangePassword: false,
    passwordChangedAt: new Date().toISOString(),
  });
  const revokedSessions = removeLocalSessions(store, userId, currentToken);
  writeLocalStore(store);
  return { ok: true, revokedSessions };
}

/**
 * Disabling ends every session and destroys the password. Enabling an account again therefore always
 * comes with a new temporary password, returned once; it is null when the status did not change.
 */
export async function setUserStatus(
  userId: string,
  status: UserStatus,
  actorUserId: string,
): Promise<
  | { ok: true; user: UserRecord; temporaryPassword: string | null }
  | { ok: false; reason: 'not_found' | 'last_superadmin' | 'self' }
> {
  const temporaryPassword = status === 'active' ? generateTemporaryPassword() : null;
  const change = {
    status,
    passwordHash: temporaryPassword ? hashPassword(temporaryPassword) : unusablePasswordHash(),
    mustChangePassword: true,
  };
  const refusal = (superadmins: string[]) => {
    if (status === 'active') return null;
    if (superadmins.length <= 1 && superadmins.includes(userId)) return 'last_superadmin' as const;
    return userId === actorUserId ? ('self' as const) : null;
  };

  if (hasDatabaseUrl()) {
    if (!isUuid(userId)) return { ok: false, reason: 'not_found' };
    await listRoles(); // Creates the default roles on a new database; the lock below needs them.
    const result = await getPostgresDb().transaction(async (tx) => {
      const superadmins = await lockActiveSuperadmins(tx);
      const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('no key update');
      if (!user) return { ok: false, reason: 'not_found' } as const;
      const reason = refusal(superadmins);
      if (reason) return { ok: false, reason } as const;
      if (user.status === status) return { ok: true, row: user, changed: false } as const;

      const now = new Date();
      const [row] = await tx
        .update(users)
        .set({ ...change, passwordChangedAt: now, updatedAt: now })
        .where(eq(users.id, userId))
        .returning();
      // Also when enabling: a sign-in under way while the account was disabled may have left a session.
      await tx.delete(sessions).where(eq(sessions.userId, userId));
      await writeAccountAudit(tx, {
        actor: { id: actorUserId },
        action: status === 'active' ? 'account.enable' : 'account.disable',
        userId,
        fields: ['status', 'password'],
      });
      return { ok: true, row: row!, changed: true } as const;
    });
    if (!result.ok) return result;
    return {
      ok: true,
      user: await hydratePostgresUser(result.row),
      temporaryPassword: result.changed ? temporaryPassword : null,
    };
  }

  const store = readLocalStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return { ok: false, reason: 'not_found' };
  const reason = refusal(activeLocalSuperadmins(store));
  if (reason) return { ok: false, reason };
  if ((user.status ?? 'active') === status) {
    return { ok: true, user: hydrateLocalUser(store, user), temporaryPassword: null };
  }
  Object.assign(user, change, { passwordChangedAt: new Date().toISOString() });
  store.sessions = store.sessions.filter((s) => s.userId !== userId);
  writeLocalStore(store);
  return { ok: true, user: hydrateLocalUser(store, user), temporaryPassword };
}

/** The current session first, then the most recently used. */
export async function listSessions(userId: string, currentToken: string): Promise<SessionRecord[]> {
  const currentHash = hashToken(currentToken);
  const currentFirst = (a: SessionRecord, b: SessionRecord) => Number(b.current) - Number(a.current);

  if (hasDatabaseUrl()) {
    const rows = await getPostgresDb()
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())))
      .orderBy(desc(sql`coalesce(${sessions.lastSeenAt}, ${sessions.createdAt})`));
    return rows
      .map((s) => ({
        id: s.id,
        deviceLabel: s.deviceLabel,
        createdAt: s.createdAt.toISOString(),
        lastSeenAt: s.lastSeenAt?.toISOString() ?? null,
        current: s.tokenHash === currentHash,
      }))
      .sort(currentFirst);
  }

  return readLocalStore()
    .sessions.filter((s) => s.userId === userId && Date.parse(s.expiresAt) > Date.now())
    .map((s) => ({
      id: s.id,
      deviceLabel: s.deviceLabel ?? null,
      createdAt: s.createdAt ?? new Date(Date.parse(s.expiresAt) - SESSION_TTL_MS).toISOString(),
      lastSeenAt: s.lastSeenAt ?? null,
      current: s.tokenHash === currentHash,
    }))
    .sort((a, b) => (b.lastSeenAt ?? b.createdAt).localeCompare(a.lastSeenAt ?? a.createdAt))
    .sort(currentFirst);
}

export async function revokeSession(sessionId: string, ownerUserId: string): Promise<boolean> {
  if (hasDatabaseUrl()) {
    if (!isUuid(sessionId)) return false;
    const removed = await getPostgresDb()
      .delete(sessions)
      .where(and(eq(sessions.id, sessionId), eq(sessions.userId, ownerUserId)))
      .returning({ id: sessions.id });
    return removed.length > 0;
  }
  const store = readLocalStore();
  const remaining = store.sessions.filter((s) => !(s.id === sessionId && s.userId === ownerUserId));
  if (remaining.length === store.sessions.length) return false;
  store.sessions = remaining;
  writeLocalStore(store);
  return true;
}

/**
 * Returns how many live sessions ended; expired ones are removed without being counted. Pass
 * `actorEmail` when an administrator does this to an account, so it is audited.
 */
export async function revokeAllSessions(
  userId: string,
  exceptToken?: string,
  actorEmail?: string,
): Promise<number> {
  if (hasDatabaseUrl()) {
    if (!isUuid(userId)) return 0;
    const now = new Date();
    return getPostgresDb().transaction(async (tx) => {
      const removed = await tx
        .delete(sessions)
        .where(
          and(
            eq(sessions.userId, userId),
            exceptToken ? ne(sessions.tokenHash, hashToken(exceptToken)) : undefined,
          ),
        )
        .returning({ expiresAt: sessions.expiresAt });
      const count = removed.filter((s) => s.expiresAt > now).length;
      if (actorEmail && count > 0) {
        await writeAccountAudit(tx, {
          actor: { email: actorEmail },
          action: 'account.sign_out_everywhere',
          userId,
          fields: ['sessions'],
        });
      }
      return count;
    });
  }
  const store = readLocalStore();
  const count = removeLocalSessions(store, userId, exceptToken);
  writeLocalStore(store);
  return count;
}

function removeLocalSessions(
  store: ReturnType<typeof readLocalStore>,
  userId: string,
  exceptToken?: string,
): number {
  const keep = exceptToken ? hashToken(exceptToken) : null;
  const removed = store.sessions.filter((s) => s.userId === userId && s.tokenHash !== keep);
  store.sessions = store.sessions.filter((s) => !removed.includes(s));
  return removed.filter((s) => Date.parse(s.expiresAt) > Date.now()).length;
}

/**
 * Counts one hit in a fixed window shared by every server instance. A bucket name belongs to one
 * limit and one window length; hash personal data such as emails before using it in the name.
 */
export async function consumeRateLimit(
  bucket: string,
  limit: number,
  windowSeconds: number,
  now: Date = new Date(),
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  let hits: number;

  if (hasDatabaseUrl()) {
    const [row] = await getPostgresDb()
      .insert(rateLimits)
      .values({ bucket, windowStart })
      .onConflictDoUpdate({
        target: [rateLimits.bucket, rateLimits.windowStart],
        set: { hits: sql`${rateLimits.hits} + 1` },
      })
      .returning({ hits: rateLimits.hits });
    hits = row!.hits;
  } else {
    const store = readLocalStore();
    const key = windowStart.toISOString();
    const current = store.rateLimits?.find((r) => r.bucket === bucket && r.windowStart === key);
    hits = (current?.hits ?? 0) + 1;
    store.rateLimits = [
      ...(store.rateLimits ?? []).filter((r) => r.bucket !== bucket),
      { bucket, windowStart: key, hits },
    ];
    writeLocalStore(store);
  }

  if (hits <= limit) return { allowed: true, retryAfterSeconds: 0 };
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((windowStart.getTime() + windowMs - now.getTime()) / 1000)),
  };
}

const RATE_LIMIT_ROWS_KEPT_MS = 24 * 60 * 60 * 1000;

/**
 * Removes windows that started more than 24 hours ago, so no limit may use a longer window. Rows that
 * another run holds are skipped: two runs at once cannot wait for each other. Postgres only, because the
 * local store keeps one row per bucket.
 */
export async function removeOldRateLimits(now: Date): Promise<number> {
  const db = getPostgresDb();
  const old = db
    .select({ bucket: rateLimits.bucket, windowStart: rateLimits.windowStart })
    .from(rateLimits)
    .where(lt(rateLimits.windowStart, new Date(now.getTime() - RATE_LIMIT_ROWS_KEPT_MS)))
    .for('update', { skipLocked: true });
  const removed = await db
    .delete(rateLimits)
    .where(inArray(sql`(${rateLimits.bucket}, ${rateLimits.windowStart})`, old));
  return removed.rowCount ?? 0;
}

const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/(Firefox|FxiOS)\//, 'Firefox'],
  [/(Chrome|CriOS)\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];
const SYSTEMS: ReadonlyArray<[RegExp, string]> = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Macintosh/, 'macOS'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
];

/** A short name such as "Chrome on macOS", so people recognise their own devices in the list. */
export function describeDevice(userAgent: string | null): string | null {
  if (!userAgent) return null;
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1];
  return browser && system ? `${browser} on ${system}` : null;
}
