import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { hashPassword, verifyPassword } from './auth';
import { getPostgresDb, hasDatabaseUrl } from './client';
import {
  hydrateLocalUser,
  hydratePostgresUser,
  readLocalStore,
  writeLocalStore,
  type UserRecord,
  type UserStatus,
} from './repository';
import { sessions, users } from './schema';

/**
 * Signing in, on Postgres or on the local JSON store. The package only exports `signIn` and
 * `authenticateUser`: the password hash that links the two steps below stays in here.
 */

type VerifiedCredentials = { userId: string; passwordHash: string };
type NewSession = { tokenHash: string; ttlDays: number; deviceLabel: string | null };

// Unknown and disabled accounts are checked against this, so a sign-in takes as long for them.
let decoyHash: string | undefined;

export async function verifyCredentials(
  email: string,
  password: string,
): Promise<VerifiedCredentials | null> {
  const normalized = email.trim().toLowerCase();
  let account: { id: string; passwordHash: string; status?: UserStatus } | undefined;
  if (hasDatabaseUrl()) {
    [account] = await getPostgresDb().select().from(users).where(eq(users.email, normalized)).limit(1);
  } else {
    account = readLocalStore().users.find((u) => u.email.toLowerCase() === normalized);
  }
  if (!account || account.status === 'disabled') {
    verifyPassword(password, (decoyHash ??= hashPassword(crypto.randomUUID())));
    return null;
  }
  if (!verifyPassword(password, account.passwordHash)) return null;
  return { userId: account.id, passwordHash: account.passwordHash };
}

/**
 * Stores the session only while the account is still active with the password that was verified.
 * Otherwise a sign-in under way during a password change or a disable would outlive it.
 */
export async function openSession(
  verified: VerifiedCredentials,
  session: NewSession,
): Promise<UserRecord | null> {
  const { userId, passwordHash } = verified;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + session.ttlDays * 24 * 60 * 60 * 1000);

  if (hasDatabaseUrl()) {
    const user = await getPostgresDb().transaction(async (tx) => {
      // Waits for a change that is still running, then checks the conditions against its result.
      const [row] = await tx
        .select()
        .from(users)
        .where(
          and(eq(users.id, userId), eq(users.status, 'active'), eq(users.passwordHash, passwordHash)),
        )
        .for('no key update');
      if (!row) return null;
      await tx.insert(sessions).values({
        userId,
        tokenHash: session.tokenHash,
        expiresAt,
        deviceLabel: session.deviceLabel,
        lastSeenAt: now,
      });
      await tx.update(users).set({ lastLoginAt: now }).where(eq(users.id, userId));
      return row;
    });
    return user ? hydratePostgresUser(user) : null;
  }

  const store = readLocalStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user || user.status === 'disabled' || user.passwordHash !== passwordHash) return null;
  store.sessions = store.sessions.filter((s) => Date.parse(s.expiresAt) > now.getTime());
  store.sessions.push({
    id: crypto.randomUUID(),
    userId,
    tokenHash: session.tokenHash,
    expiresAt: expiresAt.toISOString(),
    createdAt: now.toISOString(),
    lastSeenAt: now.toISOString(),
    deviceLabel: session.deviceLabel,
  });
  user.lastLoginAt = now.toISOString();
  writeLocalStore(store);
  return hydrateLocalUser(store, user);
}

/** Null for an unknown email, a wrong password, a disabled account, and one that changed meanwhile. */
export async function signIn(
  input: { email: string; password: string } & NewSession,
): Promise<UserRecord | null> {
  const verified = await verifyCredentials(input.email, input.password);
  return verified ? openSession(verified, input) : null;
}

/** Checks a password without opening a session. */
export async function authenticateUser(email: string, password: string): Promise<UserRecord | null> {
  const verified = await verifyCredentials(email, password);
  if (!verified) return null;
  if (hasDatabaseUrl()) {
    const [user] = await getPostgresDb().select().from(users).where(eq(users.id, verified.userId));
    return user ? hydratePostgresUser(user) : null;
  }
  const store = readLocalStore();
  const user = store.users.find((u) => u.id === verified.userId);
  return user ? hydrateLocalUser(store, user) : null;
}
