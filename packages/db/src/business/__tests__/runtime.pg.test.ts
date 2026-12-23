import crypto from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BusinessStoreUnavailableError,
  businessAudit,
  businessOperations,
  getPostgresDb,
  runMutation,
  storedFiles,
  users,
  writeAudit,
  type Actor,
  type BusinessTx,
  type MutationFailure,
} from '../../index';
import { resetBusinessTestDatabase } from '../testing';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const REFUSED: MutationFailure = { ok: false, reason: 'invalid', code: 'contoh_ditolak', message: 'Ditolak.' };

function actorFor(userId: string | null, label = 'Contoh'): Actor {
  return { userId, label, correlationId: crypto.randomUUID() };
}

it('needs a database', async () => {
  const saved = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const result = runMutation({
      actor: actorFor(null),
      operationId: 'tanpa-database',
      kind: 'contoh.buat',
      input: {},
      run: async () => ({ entityId: crypto.randomUUID() }),
      load: async () => null,
    });
    await expect(result).rejects.toBeInstanceOf(BusinessStoreUnavailableError);
  } finally {
    if (saved !== undefined) process.env.DATABASE_URL = saved;
  }
});

describe.skipIf(!databaseUrl)('runMutation', () => {
  let observer: postgres.Sql;
  let userId: string;
  let otherUserId: string;

  beforeAll(() => {
    observer = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  });
  beforeEach(async () => {
    delete process.env.DATABASE_URL;
    await resetBusinessTestDatabase(databaseUrl);
    process.env.DATABASE_URL = databaseUrl;
    const rows = await getPostgresDb()
      .insert(users)
      .values(['satu', 'dua'].map((name) => ({ email: `${name}@contoh.test`, passwordHash: 'x', displayName: name })))
      .returning();
    [userId, otherUserId] = [rows[0]!.id, rows[1]!.id];
  });
  afterAll(async () => {
    delete process.env.DATABASE_URL;
    await observer.end();
  });

  /** Stores one row and one audit entry: enough to see whether both survive or neither does. */
  async function insertFile(tx: BusinessTx, actor: Actor, name: string): Promise<{ entityId: string }> {
    const [row] = await tx
      .insert(storedFiles)
      .values({
        store: 'private',
        pathname: crypto.randomUUID(),
        originalName: name,
        contentType: 'image/png',
        byteSize: 1,
        sha256: 'x',
        uploadedBy: userId,
      })
      .returning();
    await writeAudit(tx, {
      actor,
      action: 'contoh.buat',
      entityType: 'contoh',
      entityId: row!.id,
      fields: ['original_name'],
    });
    return { entityId: row!.id };
  }

  async function loadFile(tx: BusinessTx, entityId: string) {
    const [row] = await tx.select().from(storedFiles).where(eq(storedFiles.id, entityId));
    return row ? { id: row.id, name: row.originalName } : null;
  }

  const create = (overrides: Partial<Parameters<typeof runMutation>[0]> & { actor?: Actor } = {}) => {
    const actor = overrides.actor ?? actorFor(userId);
    return runMutation({
      actor,
      operationId: 'operasi-0001',
      kind: 'contoh.buat',
      input: { id: null, name: 'contoh.png' },
      run: (tx) => insertFile(tx, actor, 'contoh.png'),
      load: loadFile,
      ...overrides,
    });
  };

  async function stored() {
    const db = getPostgresDb();
    return {
      files: await db.select().from(storedFiles),
      audit: await db.select().from(businessAudit).orderBy(asc(businessAudit.createdAt)),
      operations: await db.select().from(businessOperations),
    };
  }

  /** Waits until that many connections really stand in line for a lock, so an overlap is certain. */
  async function waitForBlocked(count: number): Promise<void> {
    const deadline = Date.now() + 5_000;
    for (;;) {
      const [row] = await observer<{ blocked: number }[]>`
        SELECT count(*)::int AS blocked FROM pg_stat_activity
        WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`;
      if (row!.blocked >= count) return;
      if (Date.now() > deadline) throw new Error(`Only ${row!.blocked} of ${count} connections are waiting.`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  it('stores the row, its audit entry and the operation, and returns what load reads', async () => {
    const actor = actorFor(userId, 'satu@contoh.test');
    const result = await create({ actor });
    const { files, audit, operations } = await stored();
    expect(files).toHaveLength(1);
    expect(result).toEqual({ ok: true, value: { id: files[0]!.id, name: 'contoh.png' }, replayed: false });
    expect(audit).toEqual([
      expect.objectContaining({
        actorId: userId,
        actorLabel: 'satu@contoh.test',
        action: 'contoh.buat',
        entityType: 'contoh',
        entityId: files[0]!.id,
        fields: ['original_name'],
        result: 'ok',
        correlationId: actor.correlationId,
      }),
    ]);
    expect(operations).toEqual([
      expect.objectContaining({
        operationId: 'operasi-0001',
        actorId: userId,
        kind: 'contoh.buat',
        entityId: files[0]!.id,
        inputHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    ]);
  });

  it('runs once when the same operation arrives five times at the same moment', async () => {
    const pids = new Set<number>();
    let runs = 0;
    const attempt = () => {
      const actor = actorFor(userId);
      return create({
        actor,
        run: async (tx) => {
          runs += 1;
          await waitForBlocked(4);
          return insertFile(tx, actor, 'contoh.png');
        },
        load: async (tx, entityId) => {
          const { rows: [row] } = await tx.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);
          pids.add(row!.pid);
          return loadFile(tx, entityId);
        },
      });
    };
    const results = await Promise.all(Array.from({ length: 5 }, attempt));

    expect(runs).toBe(1);
    expect(pids.size).toBe(5);
    expect(results.every((result) => result.ok)).toBe(true);
    expect(results.filter((result) => result.ok && !result.replayed)).toHaveLength(1);
    expect(results.filter((result) => result.ok && result.replayed)).toHaveLength(4);
    expect(new Set(results.map((result) => JSON.stringify(result.ok && result.value))).size).toBe(1);
    const { files, audit, operations } = await stored();
    expect([files.length, audit.length, operations.length]).toEqual([1, 1, 1]);
  });

  it('lets a waiting attempt take over when the first one breaks halfway', async () => {
    let runs = 0;
    const attempt = () => {
      const actor = actorFor(userId);
      return create({
        actor,
        run: async (tx) => {
          runs += 1;
          const first = runs === 1;
          if (first) await waitForBlocked(4);
          const saved = await insertFile(tx, actor, 'contoh.png');
          if (first) throw new Error('terputus');
          return saved;
        },
      });
    };
    const results = await Promise.allSettled(Array.from({ length: 5 }, attempt));

    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const values = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    expect(values.map((value) => value.ok && value.replayed).sort()).toEqual([false, true, true, true]);
    expect(runs).toBe(2);
    const { files, audit, operations } = await stored();
    expect([files.length, audit.length, operations.length]).toEqual([1, 1, 1]);
  });

  it('keeps different operations apart, also when they run at the same moment', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) => create({ operationId: `operasi-${1000 + index}` })),
    );
    expect(results.every((result) => result.ok && !result.replayed)).toBe(true);
    const { files, audit, operations } = await stored();
    expect([files.length, audit.length, operations.length]).toEqual([20, 20, 20]);
  });

  it('refuses an operation id that was used for something else or by someone else', async () => {
    await create();
    const reused = { ok: false, reason: 'invalid', code: 'operation_reused' };
    expect(await create({ kind: 'contoh.hapus' })).toMatchObject(reused);
    expect(await create({ actor: actorFor(otherUserId) })).toMatchObject(reused);
    expect(await create({ actor: actorFor(null, 'klien') })).toMatchObject(reused);
    const { files, audit, operations } = await stored();
    expect([files.length, audit.length, operations.length]).toEqual([1, 1, 1]);
  });

  it('refuses an operation id that arrives again with another input or target', async () => {
    const input = { id: 'a', body: { name: 'Contoh', lines: [{ amount: 1, unit: 'social' }, { amount: 2 }], note: null } };
    const first = await create({ input });
    expect(first).toMatchObject({ ok: true, replayed: false });

    for (const other of [
      { ...input, id: 'b' },
      { ...input, body: { ...input.body, name: 'Contoh lain' } },
      { ...input, body: { ...input.body, lines: [...input.body.lines].reverse() } },
      { ...input, body: { ...input.body, lines: [{ amount: '1', unit: 'social' }, { amount: 2 }] } },
      { id: 'a', body: { name: 'Contoh', lines: input.body.lines } },
      { ...input, extra: true },
      [input],
      null,
    ]) {
      expect(await create({ input: other }), JSON.stringify(other)).toMatchObject({
        ok: false,
        reason: 'invalid',
        code: 'operation_reused',
      });
    }

    // The same content still replays, whatever the order of its keys or the fields left undefined.
    const same = {
      body: { note: null, lines: [{ unit: 'social', amount: 1 }, { amount: 2, unit: undefined }], name: 'Contoh' },
      id: 'a',
      extra: undefined,
    };
    expect(await create({ input: same })).toEqual({ ...first, replayed: true });
    const { files, audit, operations } = await stored();
    expect([files.length, audit.length, operations.length]).toEqual([1, 1, 1]);
  });

  it('stores one of five different inputs that arrive with the same id at the same moment', async () => {
    const names = ['a.png', 'b.png', 'c.png', 'd.png', 'e.png'];
    let runs = 0;
    const results = await Promise.all(
      names.map((name) => {
        const actor = actorFor(userId);
        return create({
          actor,
          input: { name },
          run: async (tx) => {
            runs += 1;
            await waitForBlocked(4);
            return insertFile(tx, actor, name);
          },
        });
      }),
    );
    expect(runs).toBe(1);
    const winner = results.findIndex((result) => result.ok);
    expect(results[winner]).toMatchObject({ replayed: false, value: { name: names[winner] } });
    const refused = results.filter((_, index) => index !== winner);
    expect(refused.map((result) => !result.ok && result.reason === 'invalid' && result.code)).toEqual(
      Array(4).fill('operation_reused'),
    );
    const { files, audit, operations } = await stored();
    expect(files.map((file) => file.originalName)).toEqual([names[winner]]);
    expect([audit.length, operations.length]).toEqual([1, 1]);
  });

  it('refuses an input it cannot tell apart from another one', async () => {
    for (const input of [undefined, new Map([['a', 1]]), { total: Number.NaN }, { bytes: new Uint8Array(2) }, { f() {} }]) {
      await expect(create({ input })).rejects.toThrow(TypeError);
    }
    expect(await stored()).toEqual({ files: [], audit: [], operations: [] });
  });

  it('answers not_found when the record of a replay has been removed since', async () => {
    const first = await create();
    if (!first.ok) throw new Error('The first attempt failed.');
    await getPostgresDb().delete(storedFiles);
    expect(await create()).toEqual({ ok: false, reason: 'not_found' });
    expect(await create({ load: async () => undefined })).toEqual({ ok: false, reason: 'not_found' });
    expect((await stored()).operations).toHaveLength(1);
  });

  it('stores nothing when load cannot find what run has just written', async () => {
    await expect(create({ load: async () => null })).rejects.toThrow('contoh.buat');
    expect(await stored()).toEqual({ files: [], audit: [], operations: [] });
  });

  it('refuses a reused id while the first operation is still running', async () => {
    const [first, second] = await Promise.all([
      create({
        run: async (tx) => {
          await waitForBlocked(1);
          return insertFile(tx, actorFor(userId), 'contoh.png');
        },
      }),
      new Promise<Awaited<ReturnType<typeof create>>>((resolve, reject) => {
        setTimeout(() => create({ actor: actorFor(otherUserId) }).then(resolve, reject), 50);
      }),
    ]);
    expect(first).toMatchObject({ ok: true, replayed: false });
    expect(second).toMatchObject({ ok: false, code: 'operation_reused' });
  });

  it('replays an operation without a user, such as an answer from a client', async () => {
    const actor = actorFor(null, 'klien');
    expect(await create({ actor })).toMatchObject({ ok: true, replayed: false });
    expect(await create({ actor })).toMatchObject({ ok: true, replayed: true });
  });

  it('leaves nothing behind when run throws, returns a failure, or load throws', async () => {
    const actor = actorFor(userId);
    await expect(
      create({
        run: async (tx) => {
          await insertFile(tx, actor, 'contoh.png');
          throw new Error('terputus');
        },
      }),
    ).rejects.toThrow('terputus');
    expect(
      await create({
        run: async (tx) => {
          await insertFile(tx, actor, 'contoh.png');
          return REFUSED;
        },
      }),
    ).toEqual(REFUSED);
    await expect(
      create({
        load: async () => {
          throw new Error('gagal dibaca');
        },
      }),
    ).rejects.toThrow('gagal dibaca');
    expect(await stored()).toEqual({ files: [], audit: [], operations: [] });

    // The same id still works afterwards, so the user can correct the form and send it again.
    expect(await create()).toMatchObject({ ok: true, replayed: false });
  });

  it('refuses a malformed operation id before running anything', async () => {
    for (const operationId of ['pendek', 'a'.repeat(81), 'ada spasi di sini']) {
      expect(await create({ operationId })).toMatchObject({ ok: false, code: 'invalid_operation_id' });
    }
    expect(await stored()).toEqual({ files: [], audit: [], operations: [] });
  });
});
