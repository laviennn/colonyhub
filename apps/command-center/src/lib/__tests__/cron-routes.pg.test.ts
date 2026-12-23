import crypto from 'node:crypto';
import fs from 'node:fs';
import files from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { getPostgresDb, listRoles, rateLimits, registerFile, storedFiles, users, workerRuns } from '@colonyhub/db';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as daily from '@/app/api/cron/business-daily/route';
import * as articles from '@/app/api/cron/publish-scheduled/route';
import { getFileStore } from '../file-store';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const SECRET = 'rahasia-tes';
const DAY_MS = 24 * 60 * 60 * 1000;

const call = (route: Pick<typeof daily, 'GET' | 'POST'>, method: 'GET' | 'POST' = 'POST', secret: string | null = SECRET) =>
  route[method](
    new Request('http://cc.test/api/cron/contoh', {
      method,
      headers: secret === null ? {} : { authorization: `Bearer ${secret}` },
    }),
  );

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', SECRET);
  vi.stubEnv('VERCEL_ENV', '');
  vi.stubEnv('BUSINESS_SUITE_ENABLED', '');
  vi.stubEnv('OPS_ALERT_WEBHOOK_URL', '');
  for (const method of ['error', 'info'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('business-daily without a database', () => {
  beforeEach(() => vi.stubEnv('DATABASE_URL', ''));

  it('says that it needs one', async () => {
    const response = await call(daily);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, code: 'database_required' });
  });

  it('checks the secret first', async () => {
    expect((await call(daily, 'GET', null)).status).toBe(401);
    expect((await call(daily, 'POST', 'salah')).status).toBe(401);
    vi.stubEnv('CRON_SECRET', '');
    vi.stubEnv('VERCEL_ENV', 'production');
    expect((await call(daily)).status).toBe(503);
  });
});

describe.skipIf(!databaseUrl)('cron routes', () => {
  let dir: string;

  beforeEach(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    vi.stubEnv('DATABASE_URL', databaseUrl);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'colonyhub-cron-'));
    vi.stubEnv('COLONYHUB_FILES_DIR', dir);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const objects = () => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).length;
  const runs = () => getPostgresDb().select().from(workerRuns);

  /** Files without an owner and rate limit windows, all from two days ago. */
  async function addOldRows(count: number) {
    const db = getPostgresDb();
    const twoDaysAgo = new Date(Date.now() - 2 * DAY_MS);
    const [user] = await db.insert(users).values({ email: 'satu@contoh.test', passwordHash: 'x', displayName: 'Satu' }).returning();
    for (let n = 0; n < count; n += 1) {
      const file = await registerFile(
        {
          operationId: crypto.randomUUID(),
          store: 'private',
          originalName: 'struk.jpg',
          contentType: 'image/jpeg',
          byteSize: 3,
          sha256: 'a'.repeat(64),
        },
        { userId: user!.id, label: 'tes', correlationId: 'tes' },
      );
      if (!file.ok) throw new Error(file.reason);
      const { store, pathname, contentType } = file.value;
      await getFileStore().put({ store, pathname, contentType, bytes: new Uint8Array([1, 2, 3]) });
      await db.insert(rateLimits).values({ bucket: `lama-${n}`, windowStart: twoDaysAgo });
    }
    await db.update(storedFiles).set({ updatedAt: twoDaysAgo });
  }

  it('cleans up once in three calls, and records each call', async () => {
    await addOldRows(3);
    const bodies = [];
    for (const method of ['GET', 'POST', 'GET'] as const) {
      const response = await call(daily, method);
      expect(response.status).toBe(200);
      bodies.push(await response.json());
    }
    const done = (count: number) => ({
      ok: true,
      failedJobs: [],
      jobs: { 'rate-limits': { removed: count }, 'worker-runs': { removed: 0 }, 'stored-files': { removed: count, failed: 0, left: 0 } },
    });
    expect(bodies).toMatchObject([done(3), done(0), done(0)]);
    expect(objects()).toBe(0);
    const recorded = await runs();
    expect(recorded.map((run) => [run.job, run.status])).toEqual(Array(3).fill(['business-daily', 'ok']));
    expect(recorded[0]!.summary).toMatchObject({ jobs: done(3).jobs });

    expect((await call(daily, 'POST', null)).status).toBe(401);
    expect(await runs()).toHaveLength(3);
  });

  it('does the work once when triggers arrive at the same moment', { timeout: 20_000 }, async () => {
    await addOldRows(12);
    // Opening a connection can take seconds now and then, and a run that waits 3 seconds is not recorded.
    // So all five of the pool are open before the triggers arrive.
    await Promise.all(Array.from({ length: 5 }, () => getPostgresDb().execute('SELECT pg_sleep(0.05)')));
    const remove = vi.spyOn(files, 'rm');
    const responses = await Promise.all(Array.from({ length: 6 }, () => call(daily)));
    expect(responses.map((response) => response.status)).toEqual(Array(6).fill(200));
    const bodies = await Promise.all(responses.map((response) => response.json()));
    const total = (name: string) => bodies.reduce((sum, body) => sum + body.jobs[name].removed, 0);
    expect(total('rate-limits')).toBe(12);
    expect(total('stored-files')).toBe(12);
    expect(remove).toHaveBeenCalledTimes(12);
    expect(objects()).toBe(0);
    expect((await runs()).filter((run) => run.status === 'ok' && run.finishedAt)).toHaveLength(6);
  });

  it('fails only the file job when no file store is connected, and asks for a retry', async () => {
    await addOldRows(1);
    vi.stubEnv('VERCEL', '1');
    const response = await call(daily);
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      ok: false,
      failedJobs: ['stored-files'],
      jobs: { 'rate-limits': { removed: 1 }, 'stored-files': { error: 'FileStoreUnavailableError' } },
    });
    expect(await runs()).toMatchObject([{ status: 'error', summary: { failedJobs: ['stored-files'] } }]);

    vi.stubEnv('VERCEL', '');
    expect((await call(daily)).status).toBe(200);
    expect(objects()).toBe(0);
  });

  it('sends the morning email once in three calls, and none without a mail service', async () => {
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
    vi.stubEnv('RESEND_API_KEY', '');
    const mails = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ id: 'surat-1' }));
    const role = (await listRoles()).find(({ slug }) => slug === 'superadmin')!;
    await getPostgresDb()
      .insert(users)
      .values({ email: 'satu@contoh.test', passwordHash: 'x', displayName: 'Satu', roleId: role.id, digestEnabled: true });
    const digestOf = async () => (await (await call(daily)).json()).jobs['morning-digest'];
    expect(await digestOf()).toEqual({ sent: 0 });
    expect(mails).not.toHaveBeenCalled();

    // The scheduler never ran well before today, which is something to tell a superadmin.
    await getPostgresDb().delete(workerRuns);
    vi.stubEnv('RESEND_API_KEY', 'kunci-tes');
    vi.stubEnv('DIGEST_FROM', 'ringkasan@contoh.test');
    expect(await digestOf()).toEqual({ sent: 1, empty: 0, failed: 0 });
    for (let n = 0; n < 2; n += 1) expect(await digestOf()).toEqual({ sent: 0, empty: 0, failed: 0 });
    expect(mails).toHaveBeenCalledTimes(1);
  });

  it('reports a failed run by the names of its jobs only', async () => {
    await addOldRows(1);
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('OPS_ALERT_WEBHOOK_URL', 'https://peringatan.contoh.test/kirim');
    const alerts = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response());
    const { correlationId } = await (await call(daily)).json();
    expect(alerts).toHaveBeenCalledTimes(1);
    expect(JSON.parse(alerts.mock.calls[0]![1]!.body as string)).toEqual({
      event: 'business_daily.failed',
      severity: 'warning',
      service: 'colonyhub-command-center',
      failedJobs: ['stored-files'],
      correlationId,
      timestamp: expect.any(String),
    });
  });

  it('records article runs, and publishes even when that is impossible', async () => {
    expect((await call(articles)).status).toBe(200);
    expect(await runs()).toMatchObject([{ job: 'publish-scheduled', status: 'ok', summary: { publishedCount: 0 } }]);

    await getPostgresDb().execute('DROP TABLE worker_runs');
    const response = await call(articles);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, publishedCount: 0 });
  });
});
