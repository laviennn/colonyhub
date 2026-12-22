import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  assignUserRole,
  authenticateUser,
  businessAudit,
  changeOwnPassword,
  consumeRateLimit,
  createUserAccount,
  describeDevice,
  generateSessionToken,
  getPostgresDb,
  getSessionUser,
  hashPassword,
  hashToken,
  listRoles,
  listSessions,
  listUsers,
  resetUserPassword,
  revokeAllSessions,
  revokeSession,
  sessions,
  setUserStatus,
  signIn,
  users,
  type UserRecord,
} from '../index';
import { resetBusinessTestDatabase } from '../business/testing';
import { runSeed } from '../seed';
import { openSession, verifyCredentials } from '../sign-in';

const ADMIN = { email: 'admin@colonyhub.local', password: 'colonyhub-admin-dev' };
const EDITOR = { email: 'editor@colonyhub.local', password: 'colonyhub-editor-dev' };
const NEW_PASSWORD = 'lampu hijau di teras 27';

async function roleId(slug: string): Promise<string> {
  return (await listRoles()).find((role) => role.slug === slug)!.id;
}

async function findUser(email: string): Promise<UserRecord> {
  return (await listUsers()).find((user) => user.email === email)!;
}

async function storedHash(userId: string): Promise<string> {
  if (!process.env.DATABASE_URL) return readStore().users.find((u) => u.id === userId)!.passwordHash as string;
  const [row] = await getPostgresDb().select().from(users).where(eq(users.id, userId));
  return row!.passwordHash;
}

/** A session for an account whose password the test does not need to know. */
async function startSession(userId: string, deviceLabel: string | null = null, ttlDays = 7): Promise<string> {
  const { raw, hash } = generateSessionToken();
  const verified = { userId, passwordHash: await storedHash(userId) };
  expect(await openSession(verified, { tokenHash: hash, ttlDays, deviceLabel })).not.toBeNull();
  return raw;
}

async function addAccount(name: string, slug = 'editor') {
  const created = await createUserAccount(
    { email: `${name}@contoh.test`, displayName: name, roleId: await roleId(slug) },
    ADMIN.email,
  );
  if (!created.ok) throw new Error(created.reason);
  return created;
}

function contractSuite(label: string, setup: () => Promise<void>, teardown: () => void) {
  describe(`accounts (${label})`, () => {
    beforeEach(setup);
    afterEach(teardown);

    it('a new account signs in with its temporary password and must replace it', async () => {
      const created = await createUserAccount(
        { email: '  Rani@Contoh.test ', displayName: ' Rani ', roleId: await roleId('editor') },
        ADMIN.email,
      );
      if (!created.ok) throw new Error(created.reason);
      expect(created.temporaryPassword).toMatch(/^[A-Za-z0-9]{16}$/);
      expect(created.user).toMatchObject({
        email: 'rani@contoh.test',
        displayName: 'Rani',
        roleSlug: 'editor',
        status: 'active',
        mustChangePassword: true,
      });
      const signedIn = await authenticateUser('rani@contoh.test', created.temporaryPassword);
      expect(signedIn?.mustChangePassword).toBe(true);
    });

    it('refuses a taken email in any case, and an unknown role', async () => {
      const editor = await roleId('editor');
      expect(
        await createUserAccount({ email: 'ADMIN@colonyhub.local', displayName: 'X', roleId: editor }, ADMIN.email),
      ).toEqual({ ok: false, reason: 'email_taken' });
      for (const unknown of [crypto.randomUUID(), 'not-a-role']) {
        expect(
          await createUserAccount({ email: 'b@contoh.test', displayName: 'X', roleId: unknown }, ADMIN.email),
        ).toEqual({ ok: false, reason: 'role_not_found' });
      }
    });

    it('two simultaneous requests for one email create one account', async () => {
      const input = { email: 'kembar@contoh.test', displayName: 'Kembar', roleId: await roleId('editor') };
      const results = await Promise.all([
        createUserAccount(input, ADMIN.email),
        createUserAccount(input, ADMIN.email),
      ]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.find((r) => !r.ok)).toEqual({ ok: false, reason: 'email_taken' });
    });

    it('changing the password keeps the current session and ends the others', async () => {
      const { user, temporaryPassword } = await addAccount('sari');
      const [current, second, third] = [await startSession(user.id), await startSession(user.id), await startSession(user.id)];
      const other = await startSession((await findUser(EDITOR.email)).id);

      expect(
        await changeOwnPassword({
          userId: user.id,
          currentPassword: temporaryPassword,
          newPassword: NEW_PASSWORD,
          currentToken: current,
        }),
      ).toEqual({ ok: true, revokedSessions: 2 });

      expect((await getSessionUser(current))?.mustChangePassword).toBe(false);
      expect(await getSessionUser(second)).toBeNull();
      expect(await getSessionUser(third)).toBeNull();
      expect(await getSessionUser(other)).not.toBeNull();
      expect(await authenticateUser(user.email, temporaryPassword)).toBeNull();
      expect((await authenticateUser(user.email, NEW_PASSWORD))?.id).toBe(user.id);
    });

    it('refuses wrong, weak and unchanged passwords without changing anything', async () => {
      const { user, temporaryPassword } = await addAccount('budi.santoso');
      const token = await startSession(user.id);
      const change = (newPassword: string, currentPassword = temporaryPassword) =>
        changeOwnPassword({ userId: user.id, currentPassword, newPassword, currentToken: token });

      expect(await change(NEW_PASSWORD, 'salah')).toEqual({ ok: false, reason: 'wrong_password' });
      for (const weak of [
        'a1b2c3d4e5f',
        'x'.repeat(129),
        'rahasia-Budi.Santoso-99',
        'Kopi ColonyHub pagi',
        'COLONYHUB-2027-aman',
      ]) {
        expect(await change(weak), weak).toEqual({ ok: false, reason: 'weak_password' });
      }
      expect(await change(temporaryPassword)).toEqual({ ok: false, reason: 'same_password' });
      expect((await authenticateUser(user.email, temporaryPassword))?.mustChangePassword).toBe(true);

      expect(await change('a1b2c3d4e5fg')).toMatchObject({ ok: true });
    });

    it('a reset replaces the password, forces a change and ends every session', async () => {
      const editor = await findUser(EDITOR.email);
      const token = await startSession(editor.id);
      const reset = await resetUserPassword(editor.id, ADMIN.email);
      if (!reset.ok) throw new Error(reset.reason);

      expect(await getSessionUser(token)).toBeNull();
      expect(await authenticateUser(EDITOR.email, EDITOR.password)).toBeNull();
      expect((await authenticateUser(EDITOR.email, reset.temporaryPassword))?.mustChangePassword).toBe(true);
      for (const unknown of [crypto.randomUUID(), 'not-a-user']) {
        expect(await resetUserPassword(unknown, ADMIN.email)).toEqual({ ok: false, reason: 'not_found' });
      }
    });

    it('a disabled account loses its sessions and cannot sign in', async () => {
      const admin = await findUser(ADMIN.email);
      const editor = await findUser(EDITOR.email);
      const token = await startSession(editor.id);

      const disabled = await setUserStatus(editor.id, 'disabled', admin.id);
      expect(disabled).toMatchObject({ ok: true, user: { status: 'disabled' }, temporaryPassword: null });
      expect(await getSessionUser(token)).toBeNull();
      expect(await authenticateUser(EDITOR.email, EDITOR.password)).toBeNull();
      expect(await resetUserPassword(editor.id, ADMIN.email)).toEqual({ ok: false, reason: 'disabled' });

      const enabled = await setUserStatus(editor.id, 'active', admin.id);
      if (!enabled.ok || !enabled.temporaryPassword) throw new Error('expected a temporary password');
      expect(enabled.user).toMatchObject({ status: 'active', mustChangePassword: true });
      expect(await getSessionUser(token)).toBeNull();
      expect(await authenticateUser(EDITOR.email, EDITOR.password)).toBeNull();
      expect((await authenticateUser(EDITOR.email, enabled.temporaryPassword))?.id).toBe(editor.id);
    });

    it('signs in with a session, and answers null for every reason to refuse', async () => {
      const attempt = (email: string, password: string) => {
        const { raw, hash } = generateSessionToken();
        return signIn({ email, password, tokenHash: hash, ttlDays: 7, deviceLabel: 'Chrome on macOS' }).then(
          (user) => ({ user, raw }),
        );
      };
      const { user, raw } = await attempt(' Editor@colonyhub.local', EDITOR.password);
      expect(user).toMatchObject({ email: EDITOR.email });
      expect(JSON.stringify(user)).not.toContain('scrypt:');
      expect((await getSessionUser(raw))?.id).toBe(user!.id);
      expect(await listSessions(user!.id, raw)).toMatchObject([{ deviceLabel: 'Chrome on macOS', current: true }]);

      const refused = [await attempt(EDITOR.email, 'salah'), await attempt('tidak-ada@contoh.test', 'salah')];
      await setUserStatus(user!.id, 'disabled', (await findUser(ADMIN.email)).id);
      refused.push(await attempt(EDITOR.email, EDITOR.password));
      expect(refused.map((r) => r.user)).toEqual([null, null, null]);
      expect(await listSessions(user!.id, raw)).toEqual([]);
    });

    it.each([
      [
        'a password change',
        async (editor: UserRecord) => {
          const changed = await changeOwnPassword({
            userId: editor.id,
            currentPassword: EDITOR.password,
            newPassword: NEW_PASSWORD,
            currentToken: '',
          });
          expect(changed.ok).toBe(true);
        },
      ],
      [
        'a reset',
        async (editor: UserRecord) => {
          expect((await resetUserPassword(editor.id, ADMIN.email)).ok).toBe(true);
        },
      ],
      [
        'a disable',
        async (editor: UserRecord) => {
          const admin = await findUser(ADMIN.email);
          expect((await setUserStatus(editor.id, 'disabled', admin.id)).ok).toBe(true);
        },
      ],
      [
        'a disable followed by an enable',
        async (editor: UserRecord) => {
          const admin = await findUser(ADMIN.email);
          await setUserStatus(editor.id, 'disabled', admin.id);
          expect((await setUserStatus(editor.id, 'active', admin.id)).ok).toBe(true);
        },
      ],
    ])('a sign-in already under way does not survive %s', async (_name, change) => {
      const editor = await findUser(EDITOR.email);
      const verified = await verifyCredentials(EDITOR.email, EDITOR.password);
      expect(verified?.userId).toBe(editor.id);
      await change(editor);

      const { raw, hash } = generateSessionToken();
      expect(await openSession(verified!, { tokenHash: hash, ttlDays: 7, deviceLabel: null })).toBeNull();
      expect(await getSessionUser(raw)).toBeNull();
      expect(await listSessions(editor.id, raw)).toEqual([]);
    });

    it('setting the status an account already has leaves its password alone', async () => {
      const admin = await findUser(ADMIN.email);
      const editor = await findUser(EDITOR.email);
      expect(await setUserStatus(editor.id, 'active', admin.id)).toMatchObject({ ok: true, temporaryPassword: null });
      expect(await authenticateUser(EDITOR.email, EDITOR.password)).not.toBeNull();
    });

    it('refuses disabling yourself, an unknown account and the last active superadmin', async () => {
      const admin = await findUser(ADMIN.email);
      const editor = await findUser(EDITOR.email);
      expect(await setUserStatus(crypto.randomUUID(), 'disabled', admin.id)).toEqual({ ok: false, reason: 'not_found' });
      expect(await setUserStatus('not-a-user', 'disabled', admin.id)).toEqual({ ok: false, reason: 'not_found' });
      expect(await setUserStatus(admin.id, 'disabled', editor.id)).toEqual({ ok: false, reason: 'last_superadmin' });

      const second = await addAccount('dua', 'superadmin');
      expect(await setUserStatus(admin.id, 'disabled', admin.id)).toEqual({ ok: false, reason: 'self' });
      expect(await setUserStatus(second.user.id, 'disabled', admin.id)).toMatchObject({ ok: true });
      // The disabled one no longer counts, for either way of removing a superadmin.
      expect(await setUserStatus(admin.id, 'disabled', second.user.id)).toEqual({ ok: false, reason: 'last_superadmin' });
      await expect(assignUserRole(admin.id, await roleId('editor'))).rejects.toThrow(/last Super Admin/);
      expect((await findUser(ADMIN.email)).isSuperAdmin).toBe(true);
    });

    it('two superadmins removing each other at the same moment: exactly one succeeds', async () => {
      const admin = await findUser(ADMIN.email);
      const second = (await addAccount('dua', 'superadmin')).user;
      const editor = await roleId('editor');
      const superadmin = await roleId('superadmin');

      for (let round = 0; round < 3; round++) {
        const results = await Promise.all([
          setUserStatus(second.id, 'disabled', admin.id),
          setUserStatus(admin.id, 'disabled', second.id),
        ]);
        expect(results.filter((r) => r.ok)).toHaveLength(1);
        expect(results.find((r) => !r.ok)).toEqual({ ok: false, reason: 'last_superadmin' });
        const [disabled, remaining] = results[0].ok ? [second, admin] : [admin, second];
        expect(await setUserStatus(disabled.id, 'active', remaining.id)).toMatchObject({ ok: true });

        const demotions = await Promise.allSettled([
          assignUserRole(admin.id, editor),
          assignUserRole(second.id, editor),
        ]);
        expect(demotions.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        await assignUserRole(admin.id, superadmin);
        await assignUserRole(second.id, superadmin);
      }
    });

    it('lists only live sessions of the account and revokes them one at a time', async () => {
      const editor = await findUser(EDITOR.email);
      const admin = await findUser(ADMIN.email);
      const phone = await startSession(editor.id, 'Safari on iPhone');
      const laptop = await startSession(editor.id, 'Chrome on macOS');
      const hash = hashToken(await startSession(editor.id, 'Expired', -1));

      const list = await listSessions(editor.id, laptop);
      expect(list.map((s) => [s.deviceLabel, s.current])).toEqual([
        ['Chrome on macOS', true],
        ['Safari on iPhone', false],
      ]);
      expect(Date.parse(list[0]!.createdAt)).toBeGreaterThan(Date.now() - 60_000);
      expect(JSON.stringify(list)).not.toContain(hash);

      const phoneId = list[1]!.id;
      expect(await revokeSession(phoneId, admin.id)).toBe(false);
      expect(await getSessionUser(phone)).not.toBeNull();
      expect(await revokeSession(phoneId, editor.id)).toBe(true);
      expect(await revokeSession(phoneId, editor.id)).toBe(false);
      expect(await revokeSession('not-a-session', editor.id)).toBe(false);
      expect(await getSessionUser(phone)).toBeNull();
      expect(await getSessionUser(laptop)).not.toBeNull();
    });

    it('revokes all sessions, or all but the current one', async () => {
      const editor = await findUser(EDITOR.email);
      const [a, b] = [await startSession(editor.id), await startSession(editor.id)];
      expect(await revokeAllSessions(editor.id, a)).toBe(1);
      expect(await getSessionUser(b)).toBeNull();
      expect(await getSessionUser(a)).not.toBeNull();
      expect(await revokeAllSessions(editor.id)).toBe(1);
      expect(await getSessionUser(a)).toBeNull();
    });

    it('counts hits per bucket and window', async () => {
      const now = new Date('2027-01-05T03:00:10Z');
      const allowed: boolean[] = [];
      for (let i = 0; i < 4; i++) allowed.push((await consumeRateLimit('x', 3, 60, now)).allowed);
      expect(allowed).toEqual([true, true, true, false]);
      expect(await consumeRateLimit('x', 3, 60, now)).toEqual({ allowed: false, retryAfterSeconds: 50 });
      expect((await consumeRateLimit('y', 3, 60, now)).allowed).toBe(true);
      expect((await consumeRateLimit('x', 3, 60, new Date('2027-01-05T03:01:00Z'))).allowed).toBe(true);
    });

    it('simultaneous hits never exceed the limit', async () => {
      const now = new Date('2027-01-05T03:00:10Z');
      const results = await Promise.all(Array.from({ length: 8 }, () => consumeRateLimit('serentak', 3, 60, now)));
      expect(results.filter((r) => r.allowed)).toHaveLength(3);
    });
  });
}

/* ---------------- local JSON store ---------------- */

let tempFile = '';

const readStore = () =>
  JSON.parse(fs.readFileSync(tempFile, 'utf8')) as {
    users: Record<string, unknown>[];
    sessions: Record<string, unknown>[];
  };
const useTempStore = async () => {
  tempFile = path.join(os.tmpdir(), `colonyhub-accounts-${crypto.randomUUID()}.json`);
  process.env.COLONYHUB_LOCAL_DB_PATH = tempFile;
  delete process.env.DATABASE_URL;
};
const removeTempStore = () => {
  fs.rmSync(tempFile, { force: true });
  delete process.env.COLONYHUB_LOCAL_DB_PATH;
};

contractSuite('local JSON', useTempStore, removeTempStore);

describe('accounts in an older local JSON store', () => {
  beforeEach(useTempStore);
  afterEach(removeTempStore);

  it('reads missing fields as an active account that keeps its password', async () => {
    const editor = await findUser(EDITOR.email);
    const token = await startSession(editor.id);
    const store = readStore();
    for (const user of store.users) {
      for (const key of ['status', 'mustChangePassword', 'passwordChangedAt', 'lastLoginAt']) delete user[key];
    }
    for (const session of store.sessions) {
      for (const key of ['createdAt', 'lastSeenAt', 'deviceLabel']) delete session[key];
    }
    fs.writeFileSync(tempFile, JSON.stringify(store));

    expect(await getSessionUser(token)).toMatchObject({ status: 'active', mustChangePassword: false });
    const [session] = await listSessions(editor.id, token);
    expect(session).toMatchObject({ deviceLabel: null, current: true });
    expect(Math.abs(Date.parse(session!.createdAt) - Date.now())).toBeLessThan(60_000);
  });
});

/* ---------------- disposable PostgreSQL ---------------- */

const pgUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';

const usePostgres = async () => {
  // Resets first: it refuses anything but a local _test database before DATABASE_URL points there.
  await resetBusinessTestDatabase(pgUrl);
  process.env.DATABASE_URL = pgUrl;
  await runSeed({ accounts: 'development', referenceData: false }, () => {});
};
const leavePostgres = () => {
  delete process.env.DATABASE_URL;
};

describe.skipIf(!pgUrl)('Postgres', () => {
  contractSuite('postgres', usePostgres, leavePostgres);

  describe('stored rows', () => {
    beforeEach(usePostgres);
    afterEach(leavePostgres);

    it('disabling leaves no usable password hash for a deployment that ignores the status', async () => {
      const editor = await findUser(EDITOR.email);
      const admin = await findUser(ADMIN.email);
      await startSession(editor.id);
      await setUserStatus(editor.id, 'disabled', admin.id);
      const [row] = await getPostgresDb().select().from(users).where(eq(users.id, editor.id));
      expect(row!.passwordHash).not.toMatch(/^scrypt:/);
      expect(await getPostgresDb().select().from(sessions).where(eq(sessions.userId, editor.id))).toEqual([]);
    });

    it('refreshes last_seen_at at most every five minutes', async () => {
      const editor = await findUser(EDITOR.email);
      const token = await startSession(editor.id);
      const lastSeen = async () => (await getPostgresDb().select().from(sessions))[0]!.lastSeenAt!.getTime();
      const setLastSeen = (value: Date) => getPostgresDb().update(sessions).set({ lastSeenAt: value });

      const recent = new Date(Date.now() - 4 * 60_000);
      await setLastSeen(recent);
      await getSessionUser(token);
      expect(await lastSeen()).toBe(recent.getTime());

      await setLastSeen(new Date(Date.now() - 6 * 60_000));
      await getSessionUser(token);
      expect(await lastSeen()).toBeGreaterThan(Date.now() - 60_000);
    });

    it('audits account changes without passwords', async () => {
      const admin = await findUser(ADMIN.email);
      const { user, temporaryPassword } = await addAccount('tini');
      const token = await startSession(user.id);
      await changeOwnPassword({ userId: user.id, currentPassword: temporaryPassword, newPassword: NEW_PASSWORD, currentToken: token });
      await assignUserRole(user.id, await roleId('reviewer'), ADMIN.email);
      await resetUserPassword(user.id, ADMIN.email);
      await startSession(user.id);
      expect(await revokeAllSessions(user.id, undefined, ADMIN.email)).toBe(1);
      expect(await revokeAllSessions(user.id, undefined, ADMIN.email)).toBe(0);
      await setUserStatus(user.id, 'disabled', admin.id);
      await setUserStatus(user.id, 'active', admin.id);

      const rows = await getPostgresDb().select().from(businessAudit).orderBy(businessAudit.createdAt);
      expect(rows.map((r) => [r.action, r.actorLabel])).toEqual([
        ['account.create', ADMIN.email],
        ['account.change_password', user.email],
        ['account.change_role', ADMIN.email],
        ['account.reset_password', ADMIN.email],
        ['account.sign_out_everywhere', ADMIN.email],
        ['account.disable', ADMIN.email],
        ['account.enable', ADMIN.email],
      ]);
      expect(rows.every((r) => r.entityId === user.id && r.result === 'ok')).toBe(true);
      expect(rows[0]!.actorId).toBe(admin.id);
      const text = JSON.stringify(rows);
      expect(text).not.toContain(temporaryPassword);
      expect(text).not.toContain(NEW_PASSWORD);
    });

    it('a sign-in waits for a password change that has not committed yet, then is refused', async () => {
      const editor = await findUser(EDITOR.email);
      const verified = await verifyCredentials(EDITOR.email, EDITOR.password);
      let opened: ReturnType<typeof openSession> | undefined;
      let settled = false;
      await getPostgresDb().transaction(async (tx) => {
        await tx.update(users).set({ passwordHash: hashPassword(NEW_PASSWORD) }).where(eq(users.id, editor.id));
        opened = openSession(verified!, {
          tokenHash: generateSessionToken().hash,
          ttlDays: 7,
          deviceLabel: null,
        }).finally(() => (settled = true));
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(settled).toBe(false);
      });
      expect(await opened).toBeNull();
      expect(await getPostgresDb().select().from(sessions)).toEqual([]);
    });

    it('two superadmins resetting each other at the same moment do not deadlock', async () => {
      const second = (await addAccount('dua', 'superadmin')).user;
      const admin = await findUser(ADMIN.email);
      for (let round = 0; round < 5; round++) {
        const results = await Promise.all([
          resetUserPassword(second.id, admin.email),
          resetUserPassword(admin.id, second.email),
        ]);
        expect(results.every((r) => r.ok)).toBe(true);
      }
    });

    it('an account stored without role_id still counts as the superadmin it is', async () => {
      const editor = await findUser(EDITOR.email);
      await getPostgresDb()
        .insert(users)
        .values({ email: 'lama@contoh.test', displayName: 'Lama', role: 'admin', passwordHash: hashPassword('x') });
      const admin = await findUser(ADMIN.email);
      const legacy = await findUser('lama@contoh.test');
      expect(legacy.isSuperAdmin).toBe(true);
      expect(await setUserStatus(admin.id, 'disabled', editor.id)).toMatchObject({ ok: true });
      expect(await setUserStatus(legacy.id, 'disabled', editor.id)).toEqual({ ok: false, reason: 'last_superadmin' });
    });
  });

  afterAll(async () => {
    process.env.DATABASE_URL = pgUrl;
    await getPostgresDb().$client.end();
    delete process.env.DATABASE_URL;
  });
});

describe('describeDevice', () => {
  it.each([
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', 'Chrome on macOS'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 'Safari on macOS'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 'Safari on iPhone'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1', 'Chrome on iPhone'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0', 'Edge on Windows'],
    ['Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36', 'Chrome on Android'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'Firefox on Linux'],
    ['curl/8.7.1', null],
    [null, null],
  ])('%s', (userAgent, label) => {
    expect(describeDevice(userAgent)).toBe(label);
  });
});
