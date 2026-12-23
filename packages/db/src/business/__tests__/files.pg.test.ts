import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attachFile,
  businessAudit,
  canReadFile,
  detachFile,
  emptyMenuPermission,
  findStoredFile,
  getPostgresDb,
  registerFile,
  removeExpiredFiles,
  sniffContentType,
  storedFiles,
  users,
  type Actor,
  type RegisterFileInput,
  type StoredFileRecord,
  type UserRecord,
} from '../../index';
import { resetBusinessTestDatabase } from '../testing';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const DAY_MS = 24 * 60 * 60 * 1000;
const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part)))));

describe('sniffContentType', () => {
  it.each([
    ['image/jpeg', bytes([0xff, 0xd8, 0xff, 0xe0], 'JFIF')],
    ['image/png', bytes([0x89], 'PNG\r\n', [0x1a], '\n', 'IHDR')],
    ['image/webp', bytes('RIFF', [1, 2, 3, 4], 'WEBPVP8 ')],
    ['application/pdf', bytes('%PDF-1.7\n')],
  ])('recognises %s by its content', (type, content) => {
    expect(sniffContentType(content)).toBe(type);
  });

  it.each([
    ['nothing', bytes('')],
    ['HTML', bytes('<!doctype html><script>alert(1)</script>')],
    ['SVG', bytes('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['SVG after an XML header', bytes('<?xml version="1.0"?><svg></svg>')],
    ['GIF', bytes('GIF89a')],
    ['another RIFF format', bytes('RIFF', [1, 2, 3, 4], 'WAVEfmt ')],
    ['HTML that mentions a PDF', bytes('<html>%PDF-1.7')],
    ['a cut off JPEG header', bytes([0xff, 0xd8])],
  ])('refuses %s', (_name, content) => {
    expect(sniffContentType(content)).toBeNull();
  });
});

function userWith(id: string, permissions: UserRecord['permissions'] = {}, isSuperAdmin = false): UserRecord {
  return { id, permissions, isSuperAdmin } as UserRecord;
}

describe('canReadFile', () => {
  const uploader = crypto.randomUUID();
  const file = (overrides: Partial<StoredFileRecord>): StoredFileRecord => ({
    id: crypto.randomUUID(),
    store: 'private',
    pathname: '2026/contoh.pdf',
    originalName: 'contoh.pdf',
    contentType: 'application/pdf',
    byteSize: 1,
    sha256: 'x',
    ownerType: null,
    ownerId: null,
    uploadedBy: uploader,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
  const other = userWith(crypto.randomUUID());
  const finance = userWith(crypto.randomUUID(), { finance: { ...emptyMenuPermission(), view: true } });
  const superadmin = userWith(crypto.randomUUID(), {}, true);

  it('shows a file without an owner to its uploader only', () => {
    expect(canReadFile(userWith(uploader), file({}))).toBe(true);
    for (const user of [other, finance, superadmin]) expect(canReadFile(user, file({}))).toBe(false);
  });

  it.each(['expense', 'payment'])('needs finance:view for the proof of an %s, also for the uploader', (ownerType) => {
    const proof = file({ ownerType, ownerId: crypto.randomUUID() });
    expect(canReadFile(finance, proof)).toBe(true);
    expect(canReadFile(superadmin, proof)).toBe(true);
    expect(canReadFile(userWith(uploader), proof)).toBe(false);
    expect(canReadFile(other, proof)).toBe(false);
  });

  it.each(['unknown', 'constructor', '__proto__', ''])('shows a file of owner type "%s" to nobody', (ownerType) => {
    const proof = file({ ownerType, ownerId: crypto.randomUUID() });
    for (const user of [userWith(uploader), other, finance, superadmin]) expect(canReadFile(user, proof)).toBe(false);
  });

  it('shows a deleted file to nobody', () => {
    expect(canReadFile(userWith(uploader), file({ deletedAt: new Date() }))).toBe(false);
  });
});

describe.skipIf(!databaseUrl)('stored files', () => {
  let actor: Actor;
  let other: Actor;

  beforeEach(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    process.env.DATABASE_URL = databaseUrl;
    const rows = await getPostgresDb()
      .insert(users)
      .values(['satu', 'dua'].map((name) => ({ email: `${name}@contoh.test`, passwordHash: 'x', displayName: name })))
      .returning();
    [actor, other] = rows.map((row) => ({
      userId: row.id,
      label: row.email,
      correlationId: crypto.randomUUID(),
    })) as [Actor, Actor];
  });
  afterAll(() => {
    delete process.env.DATABASE_URL;
  });

  const input = (overrides: Partial<RegisterFileInput> = {}): RegisterFileInput => ({
    operationId: crypto.randomUUID(),
    store: 'private',
    originalName: 'struk.jpg',
    contentType: 'image/jpeg',
    byteSize: 1_234,
    sha256: 'a'.repeat(64),
    ...overrides,
  });
  async function register(overrides: Partial<RegisterFileInput> = {}, by = actor): Promise<StoredFileRecord> {
    const result = await registerFile(input(overrides), by);
    if (!result.ok) throw new Error(result.reason);
    return result.value;
  }
  const attach = (options: Omit<Parameters<typeof attachFile>[1], 'ownerType'>) =>
    getPostgresDb().transaction((tx) => attachFile(tx, { ownerType: 'expense', ...options }));
  const detach = (fileId: string) => getPostgresDb().transaction((tx) => detachFile(tx, fileId));
  const later = (ms: number) => new Date(Date.now() + ms);

  describe('registerFile', () => {
    it('stores a file without an owner, and audits it', async () => {
      const file = await register();
      expect(file).toMatchObject({
        store: 'private',
        originalName: 'struk.jpg',
        contentType: 'image/jpeg',
        byteSize: 1_234,
        ownerType: null,
        ownerId: null,
        uploadedBy: actor.userId,
        deletedAt: null,
      });
      expect(await findStoredFile(file.id)).toEqual(file);
      const audit = await getPostgresDb().select().from(businessAudit).where(eq(businessAudit.entityId, file.id));
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ actorId: actor.userId, action: 'file.upload', entityType: 'file' });
    });

    it.each([
      ['../../etc/passwd.jpg', 'passwd.jpg'],
      ['C:\\Users\\Contoh\\struk.jpg', 'struk.jpg'],
      ['/mutlak/struk.jpg', 'struk.jpg'],
      ['struk\r\nSet-Cookie: x=1.jpg', 'strukSet-Cookie: x=1.jpg'],
      ['struk\u202Egpj.exe', 'strukgpj.exe'],
      ['..', 'berkas.jpg'],
      ['   ', 'berkas.jpg'],
      ['', 'berkas.jpg'],
    ])('keeps the name %j out of the pathname', async (originalName, stored) => {
      const file = await register({ originalName });
      expect(file.pathname).toMatch(/^20\d\d\/[0-9a-f]{8}-[0-9a-f-]{27}\.jpg$/);
      expect(file.originalName).toBe(stored);
    });

    it('cuts a very long name', async () => {
      expect((await register({ originalName: `${'a'.repeat(5_000)}.jpg` })).originalName).toHaveLength(200);
      // Half an emoji would make the name impossible to send in a header.
      const { originalName } = await register({ originalName: `${'a'.repeat(199)}📎.jpg` });
      expect(originalName).toBe(`${'a'.repeat(199)}📎`);
    });

    it('answers a retry with the same file, and refuses the id for another one', async () => {
      const first = input();
      const file = await registerFile(first, actor);
      expect(await registerFile({ ...first }, actor)).toEqual({ ...file, replayed: true });
      expect(await registerFile({ ...first, sha256: 'b'.repeat(64) }, actor)).toMatchObject({ code: 'operation_reused' });
      expect(await getPostgresDb().select().from(storedFiles)).toHaveLength(1);
    });
  });

  describe('attachFile', () => {
    it('gives a new file of the actor its owner, once', async () => {
      const file = await register();
      const ownerId = crypto.randomUUID();
      expect(await attach({ fileId: file.id, ownerId, actor })).toBe(true);
      expect(await findStoredFile(file.id)).toMatchObject({ ownerType: 'expense', ownerId });
      expect(await attach({ fileId: file.id, ownerId: crypto.randomUUID(), actor })).toBe(false);
      expect(await findStoredFile(file.id)).toMatchObject({ ownerId });
    });

    it('refuses a file of someone else, an unknown one and an id that is no uuid', async () => {
      const file = await register({}, other);
      const ownerId = crypto.randomUUID();
      expect(await attach({ fileId: file.id, ownerId, actor })).toBe(false);
      expect(await attach({ fileId: file.id, ownerId, actor: { ...actor, userId: null } })).toBe(false);
      expect(await attach({ fileId: crypto.randomUUID(), ownerId, actor })).toBe(false);
      expect(await attach({ fileId: 'bukan-uuid', ownerId, actor })).toBe(false);
      expect(await findStoredFile(file.id)).toMatchObject({ ownerType: null, ownerId: null });
    });

    it('refuses a public file as proof', async () => {
      const file = await register({ store: 'public' });
      expect(await attach({ fileId: file.id, ownerId: crypto.randomUUID(), actor })).toBe(false);
    });

    it('moves a file from the record it replaces, whoever uploaded it, and from no other record', async () => {
      const file = await register();
      const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
      await attach({ fileId: file.id, ownerId: first, actor });
      expect(await attach({ fileId: file.id, ownerId: second, actor: other, movedFrom: crypto.randomUUID() })).toBe(false);
      expect(
        await getPostgresDb().transaction((tx) =>
          attachFile(tx, { fileId: file.id, ownerType: 'payment', ownerId: second, actor: other, movedFrom: first }),
        ),
      ).toBe(false);
      expect(await attach({ fileId: file.id, ownerId: second, actor: other, movedFrom: first })).toBe(true);
      expect(await findStoredFile(file.id)).toMatchObject({ ownerType: 'expense', ownerId: second });
    });

    it('gives a file to one of two records that ask at the same moment', async () => {
      const file = await register();
      const owners = [crypto.randomUUID(), crypto.randomUUID()];
      const answers = await Promise.all(owners.map((ownerId) => attach({ fileId: file.id, ownerId, actor })));
      expect(answers.filter(Boolean)).toHaveLength(1);
      expect((await findStoredFile(file.id))!.ownerId).toBe(owners[answers.indexOf(true)]);
    });

    it('is undone together with the record it belongs to', async () => {
      const file = await register();
      await expect(
        getPostgresDb().transaction(async (tx) => {
          expect(await attachFile(tx, { fileId: file.id, ownerType: 'expense', ownerId: crypto.randomUUID(), actor })).toBe(true);
          throw new Error('catatan gagal disimpan');
        }),
      ).rejects.toThrow('catatan gagal disimpan');
      expect(await findStoredFile(file.id)).toMatchObject({ ownerType: null });
    });
  });

  describe('removeExpiredFiles', () => {
    const fakeStore = () => ({ remove: vi.fn(async (_store: 'private' | 'public', _pathname: string) => {}) });

    it('removes files without an owner after 24 hours and keeps the others', async () => {
      const [attached, loose, publicFile] = [await register(), await register(), await register({ store: 'public' })];
      await attach({ fileId: attached.id, ownerId: crypto.randomUUID(), actor });

      const store = fakeStore();
      expect(await removeExpiredFiles(later(DAY_MS - 60_000), store)).toEqual({ removed: 0, failed: 0, left: 0 });
      expect(store.remove).not.toHaveBeenCalled();

      expect(await removeExpiredFiles(later(2 * DAY_MS), store)).toEqual({ removed: 2, failed: 0, left: 0 });
      expect(store.remove.mock.calls.sort()).toEqual([
        ['private', loose.pathname],
        ['public', publicFile.pathname],
      ]);
      expect(await findStoredFile(loose.id)).toBeNull();
      expect(await findStoredFile(attached.id)).not.toBeNull();
      expect(await getPostgresDb().select().from(storedFiles)).toHaveLength(1);
      expect(await removeExpiredFiles(later(2 * DAY_MS), store)).toEqual({ removed: 0, failed: 0, left: 0 });
    });

    it('removes a replaced proof 24 hours after it was detached', async () => {
      const file = await register();
      await attach({ fileId: file.id, ownerId: crypto.randomUUID(), actor });
      const twoDaysAgo = later(-2 * DAY_MS);
      await getPostgresDb().update(storedFiles).set({ createdAt: twoDaysAgo, updatedAt: twoDaysAgo });

      await detach(file.id);
      expect(await findStoredFile(file.id)).toMatchObject({ ownerType: null, ownerId: null });
      const store = fakeStore();
      expect(await removeExpiredFiles(new Date(), store)).toEqual({ removed: 0, failed: 0, left: 0 });
      expect(await removeExpiredFiles(later(DAY_MS + 60_000), store)).toEqual({ removed: 1, failed: 0, left: 0 });
    });

    it('hides a file before its object goes, and finishes later what broke in between', async () => {
      const [stuck, fine] = [await register(), await register()];
      const store = fakeStore();
      store.remove.mockImplementation(async (_store, pathname) => {
        // By now the row must already be useless to everyone else.
        expect(await findStoredFile(pathname === stuck.pathname ? stuck.id : fine.id)).toBeNull();
        if (pathname === stuck.pathname) throw new Error('penyimpanan sedang mati');
      });
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect(await removeExpiredFiles(later(2 * DAY_MS), store)).toEqual({ removed: 1, failed: 1, left: 0 });
        const output = logged.mock.calls.flat().join('\n');
        expect(output).toContain(stuck.id);
        expect(output).not.toContain('penyimpanan sedang mati');
      } finally {
        logged.mockRestore();
      }
      expect(await attach({ fileId: stuck.id, ownerId: crypto.randomUUID(), actor })).toBe(false);

      // The next run does not wait for another 24 hours.
      const working = fakeStore();
      expect(await removeExpiredFiles(new Date(), working)).toEqual({ removed: 1, failed: 0, left: 0 });
      expect(working.remove).toHaveBeenCalledWith('private', stuck.pathname);
      expect(await getPostgresDb().select().from(storedFiles)).toHaveLength(0);
    });

    it('never touches the object of a file that a record still points at', async () => {
      const [used, loose] = [await register(), await register()];
      const db = getPostgresDb();
      await db.execute('CREATE TABLE contoh_catatan (proof_file_id uuid REFERENCES stored_files (id) ON DELETE RESTRICT)');
      await db.execute(`INSERT INTO contoh_catatan VALUES ('${used.id}')`);
      const store = fakeStore();
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect(await removeExpiredFiles(later(2 * DAY_MS), store)).toEqual({ removed: 1, failed: 1, left: 0 });
      } finally {
        logged.mockRestore();
      }
      expect(store.remove.mock.calls).toEqual([['private', loose.pathname]]);
      expect((await db.select().from(storedFiles)).map((row) => row.id)).toEqual([used.id]);
    });

    it('removes a file once when two runs overlap', async () => {
      const file = await register();
      const store = fakeStore();
      const runs = await Promise.all([1, 2].map(() => removeExpiredFiles(later(2 * DAY_MS), store)));
      expect(runs.reduce((sum, run) => sum + run.removed, 0)).toBe(1);
      expect(runs.every((run) => run.failed === 0)).toBe(true);
      expect(store.remove.mock.calls).toEqual([['private', file.pathname]]);
    });

    it('does not wait for a file that another run is removing', async () => {
      const [first, next] = [await register(), await register()];
      const slow = fakeStore();
      const fast = fakeStore();
      let finish!: () => void;
      slow.remove.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
      const slowRun = removeExpiredFiles(later(2 * DAY_MS), slow);
      await vi.waitFor(() => expect(slow.remove).toHaveBeenCalledTimes(1));
      expect(await removeExpiredFiles(later(2 * DAY_MS), fast)).toEqual({ removed: 1, failed: 0, left: 0 });
      finish();
      expect(await slowRun).toEqual({ removed: 1, failed: 0, left: 0 });
      expect(slow.remove.mock.calls).toEqual([['private', first.pathname]]);
      expect(fast.remove.mock.calls).toEqual([['private', next.pathname]]);
    });

    describe('at the same moment as attachFile', () => {
      let second: postgres.Sql;
      beforeAll(() => {
        second = postgres(databaseUrl, { max: 1, onnotice: () => {} });
      });
      afterAll(() => second.end());

      /** Waits until that many connections stand in line for a lock, so the overlap is certain. */
      async function waitForBlocked(count: number): Promise<void> {
        await vi.waitFor(
          async () => {
            const { rows: [row] } = await getPostgresDb().execute<{ blocked: number }>(
              `SELECT count(*)::int AS blocked FROM pg_stat_activity
               WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`,
            );
            expect(row!.blocked).toBe(count);
          },
          { timeout: 5_000, interval: 10 },
        );
      }

      it('does not wait for a file that is taken right after its removal failed', async () => {
        const file = await register();
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        let release!: () => void;
        const released = new Promise<void>((resolve) => (release = resolve));
        let holder!: Promise<unknown>;
        const store = fakeStore();
        store.remove.mockImplementation(async () => {
          // Stands in line now, so it gets the row the moment the failed removal rolls back.
          holder = second.begin(async (sql) => {
            await sql`SELECT 1 FROM stored_files WHERE id = ${file.id} FOR UPDATE`;
            await released;
          });
          await waitForBlocked(1);
          throw new Error('penyimpanan sedang mati');
        });
        const run = removeExpiredFiles(later(2 * DAY_MS), store);
        try {
          const outcome = await Promise.race([run, new Promise((resolve) => setTimeout(() => resolve('menunggu'), 2_000))]);
          expect(outcome).toEqual({ removed: 0, failed: 1, left: 0 });
        } finally {
          release();
          await Promise.allSettled([holder, run]);
          logged.mockRestore();
        }
      });

      it('leaves a file alone while attachFile holds it', async () => {
        const file = await register();
        const ownerId = crypto.randomUUID();
        const store = fakeStore();
        await getPostgresDb().transaction(async (tx) => {
          expect(await attachFile(tx, { fileId: file.id, ownerType: 'expense', ownerId, actor })).toBe(true);
          expect(await removeExpiredFiles(later(2 * DAY_MS), store)).toEqual({ removed: 0, failed: 0, left: 0 });
        });
        expect(store.remove).not.toHaveBeenCalled();
        expect(await findStoredFile(file.id)).toMatchObject({ ownerType: 'expense', ownerId, deletedAt: null });
      });

      it('refuses attachFile when the cleanup marked the file first', async () => {
        const file = await register();
        let attached!: Promise<boolean>;
        await second.begin(async (sql) => {
          await sql`UPDATE stored_files SET deleted_at = now() WHERE id = ${file.id}`;
          attached = attach({ fileId: file.id, ownerId: crypto.randomUUID(), actor });
          await waitForBlocked(1);
        });
        expect(await attached).toBe(false);
        expect(await removeExpiredFiles(new Date(), fakeStore())).toEqual({ removed: 1, failed: 0, left: 0 });
      });
    });

    describe('limits per run', () => {
      it('takes a number of files per run and says how many are left', async () => {
        for (let n = 0; n < 5; n += 1) await register();
        const store = fakeStore();
        const run = () => removeExpiredFiles(later(2 * DAY_MS), store, { maxFiles: 2 });
        expect(await run()).toEqual({ removed: 2, failed: 0, left: 3 });
        expect(await run()).toEqual({ removed: 2, failed: 0, left: 1 });
        expect(await run()).toEqual({ removed: 1, failed: 0, left: 0 });
        expect(store.remove).toHaveBeenCalledTimes(5);
      });

      it('starts no file after the stop time', async () => {
        for (let n = 0; n < 3; n += 1) await register();
        const store = fakeStore();
        const stopAt = Date.now() + 300;
        store.remove.mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 400)));
        expect(await removeExpiredFiles(later(2 * DAY_MS), store, { stopAt })).toEqual({ removed: 1, failed: 0, left: 2 });
        expect(await removeExpiredFiles(later(2 * DAY_MS), store, { stopAt })).toEqual({ removed: 0, failed: 0, left: 2 });
      });

      it('puts a file that fails behind the others', async () => {
        const [stuck, fine] = [await register(), await register()];
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const store = fakeStore();
        store.remove.mockImplementation(async (_store, pathname) => {
          if (pathname === stuck.pathname) throw new Error('penyimpanan sedang mati');
        });
        try {
          const run = () => removeExpiredFiles(later(2 * DAY_MS), store, { maxFiles: 1 });
          expect(await run()).toEqual({ removed: 0, failed: 1, left: 1 });
          expect(await run()).toEqual({ removed: 1, failed: 0, left: 1 });
          expect(store.remove).toHaveBeenLastCalledWith('private', fine.pathname);
        } finally {
          logged.mockRestore();
        }
      });
    });

    it('answers a late retry of a removed upload with not_found', async () => {
      const first = input();
      await registerFile(first, actor);
      await removeExpiredFiles(later(2 * DAY_MS), fakeStore());
      expect(await registerFile(first, actor)).toEqual({ ok: false, reason: 'not_found' });
    });
  });
});
