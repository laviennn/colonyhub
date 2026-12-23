import { asc, eq } from 'drizzle-orm';
import postgres from 'postgres';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorName,
  getPostgresDb,
  lastWorkerRun,
  rateLimits,
  recordWorkerRun,
  removeOldRateLimits,
  removeOldWorkerRuns,
  workerRuns,
} from '../../index';
import { resetBusinessTestDatabase } from '../testing';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const HOUR_MS = 60 * 60 * 1000;

it('runs the job without a record when there is no database', async () => {
  vi.stubEnv('DATABASE_URL', '');
  try {
    expect(await recordWorkerRun('publish-scheduled', async () => ({ publishedCount: 1 }))).toEqual({ publishedCount: 1 });
  } finally {
    vi.unstubAllEnvs();
  }
});

describe('errorName', () => {
  const withCode = (code: unknown) => Object.assign(new Error('Key (email)=(ibu@contoh.test) sudah ada'), { code });

  it.each([
    [withCode('23503'), 'SQLSTATE 23503'],
    [withCode('57P01'), 'SQLSTATE 57P01'],
    [withCode('CONNECT_TIMEOUT'), 'Error CONNECT_TIMEOUT'],
    [new TypeError('ibu@contoh.test'), 'TypeError'],
    ['ibu@contoh.test', 'unknown'],
  ])('names the kind of error and its code: %#', (error, name) => {
    expect(errorName(error)).toBe(name);
  });

  it.each([['ibu@contoh.test'], ['081234567890'], ['Ibu Contoh'], [23503], [undefined]])(
    'leaves out a code that could be something else: %s',
    (code) => expect(errorName(withCode(code))).toBe('Error'),
  );
});

describe.skipIf(!databaseUrl)('worker runs', () => {
  const logged = vi.spyOn(console, 'error');

  beforeEach(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    process.env.DATABASE_URL = databaseUrl;
    logged.mockReset().mockImplementation(() => {});
  });
  afterEach(() => {
    delete process.env.DATABASE_URL;
  });
  afterAll(() => logged.mockRestore());

  const runs = () => getPostgresDb().select().from(workerRuns).orderBy(asc(workerRuns.startedAt));

  it('records a run, and shows it as unfinished and not ok while it works', async () => {
    const result = await recordWorkerRun('business-daily', async () => {
      expect(await runs()).toMatchObject([{ job: 'business-daily', finishedAt: null, status: 'error', summary: {} }]);
      expect(await lastWorkerRun('business-daily')).toBeNull();
      return { removed: 2 };
    });
    expect(result).toEqual({ removed: 2 });

    const [run] = await runs();
    expect(run).toMatchObject({ status: 'ok', summary: { removed: 2 } });
    expect(run!.finishedAt!.getTime()).toBeGreaterThanOrEqual(run!.startedAt.getTime());
    expect(await lastWorkerRun('business-daily')).toEqual({ status: 'ok', finishedAt: run!.finishedAt!.toISOString() });
    expect(await lastWorkerRun('publish-scheduled')).toBeNull();
  });

  it('records a run that reports a failure as error, with its summary', async () => {
    const summary = { failedJobs: ['contoh'] };
    expect(await recordWorkerRun('business-daily', async () => summary, (value) => value.failedJobs.length > 0)).toBe(summary);
    expect(await runs()).toMatchObject([{ status: 'error', summary }]);
    expect(await lastWorkerRun('business-daily')).toMatchObject({ status: 'error' });
  });

  it('passes on what a run throws, and records only the kind of error', async () => {
    const error = new TypeError('ibu@contoh.test tidak bisa dihubungi');
    await expect(
      recordWorkerRun('publish-scheduled', async () => {
        throw error;
      }),
    ).rejects.toBe(error);
    const [run] = await runs();
    expect(run).toMatchObject({ status: 'error', summary: { error: 'TypeError' } });
    expect(run!.finishedAt).not.toBeNull();
  });

  it('gives the last finished run of a job', async () => {
    await recordWorkerRun('business-daily', async () => ({}));
    await recordWorkerRun('business-daily', async () => ({}), () => true);
    expect(await lastWorkerRun('business-daily')).toMatchObject({ status: 'error' });
    await recordWorkerRun('business-daily', async () => ({}));
    expect(await lastWorkerRun('business-daily')).toMatchObject({ status: 'ok' });
  });

  it('never stops the work because the record cannot be written', async () => {
    await getPostgresDb().execute('ALTER TABLE worker_runs RENAME TO worker_runs_hilang');
    expect(await recordWorkerRun('publish-scheduled', async () => ({ publishedCount: 1 }))).toEqual({ publishedCount: 1 });

    await getPostgresDb().execute('ALTER TABLE worker_runs_hilang RENAME TO worker_runs');
    const halfway = recordWorkerRun('publish-scheduled', async () => {
      await getPostgresDb().execute('ALTER TABLE worker_runs RENAME TO worker_runs_hilang');
      return { publishedCount: 2 };
    });
    expect(await halfway).toEqual({ publishedCount: 2 });
    expect(logged).toHaveBeenCalledTimes(2);
  });

  it('gives the SQLSTATE of a refusal by the database', async () => {
    const failing = recordWorkerRun('business-daily', async () => {
      await getPostgresDb().execute('SELECT 1 FROM tabel_yang_tidak_ada');
      return {};
    });
    await expect(failing).rejects.toThrow();
    expect(await runs()).toMatchObject([{ status: 'error', summary: { error: 'SQLSTATE 42P01' } }]);
  });

  describe('while the table is locked', () => {
    let second: postgres.Sql;
    beforeEach(() => {
      second = postgres(databaseUrl, { max: 1, onnotice: () => {} });
    });
    afterEach(() => second.end());

    it('starts the work after about 3 seconds, and leaves no write waiting', async () => {
      const started = Date.now();
      let waited = Infinity;
      await second.begin(async (sql) => {
        await sql`LOCK TABLE worker_runs IN ACCESS EXCLUSIVE MODE`;
        // As many runs as the pool has connections: writes that kept theirs would leave none for the work.
        const work = Array.from({ length: 5 }, () =>
          recordWorkerRun('publish-scheduled', async () => {
            const { rows: [row] } = await getPostgresDb().execute<{ one: number }>('SELECT 1 AS one');
            return { publishedCount: row!.one };
          }),
        );
        expect(await Promise.all(work)).toEqual(Array(5).fill({ publishedCount: 1 }));
        waited = Date.now() - started;
      });
      expect(waited).toBeLessThan(4_000);
      expect(await runs()).toEqual([]);
    });

    it('gives the result after about 3 seconds when the lock comes during the work', async () => {
      let finished = 0;
      let release!: () => void;
      let holder!: Promise<unknown>;
      const summary = await recordWorkerRun('business-daily', async () => {
        await new Promise<void>((locked) => {
          holder = second.begin(async (sql) => {
            await sql`LOCK TABLE worker_runs IN ACCESS EXCLUSIVE MODE`;
            locked();
            await new Promise<void>((resolve) => (release = resolve));
          });
        });
        finished = Date.now();
        return { removed: 1 };
      });
      const waited = Date.now() - finished;
      release();
      await holder;
      expect(summary).toEqual({ removed: 1 });
      expect(waited).toBeLessThan(4_000);
      expect(await runs()).toMatchObject([{ status: 'error', finishedAt: null }]);
    });
  });

  describe('removeOldWorkerRuns', () => {
    const now = new Date('2027-06-01T01:00:00.000Z');
    const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * HOUR_MS);
    const add = async (job: 'publish-scheduled' | 'business-daily', days: number, status: 'ok' | 'error') => {
      const startedAt = daysAgo(days);
      await getPostgresDb().insert(workerRuns).values({ job, startedAt, finishedAt: startedAt, status });
    };
    const kept = async () =>
      (await runs()).map((run) => [run.job, (now.getTime() - run.startedAt.getTime()) / (24 * HOUR_MS), run.status]);

    it('keeps 90 days, and the last successful run of each job whatever its age', async () => {
      await add('business-daily', 200, 'ok');
      await add('business-daily', 150, 'ok');
      await add('business-daily', 120, 'error');
      await add('business-daily', 90, 'error');
      await add('publish-scheduled', 100, 'ok');
      await add('publish-scheduled', 91, 'error');
      await add('publish-scheduled', 1, 'ok');
      expect(await removeOldWorkerRuns(now)).toBe(4);
      expect(await kept()).toEqual([
        ['business-daily', 150, 'ok'],
        ['business-daily', 90, 'error'],
        ['publish-scheduled', 1, 'ok'],
      ]);
      expect(await removeOldWorkerRuns(now)).toBe(0);
    });

    it('counts every row once when runs overlap', async () => {
      await getPostgresDb().execute(
        `INSERT INTO worker_runs (job, started_at, status)
         SELECT 'publish-scheduled', timestamptz '2027-01-01' + n * interval '1 minute', 'ok' FROM generate_series(1, 3000) n`,
      );
      const removed = await Promise.all(Array.from({ length: 4 }, () => removeOldWorkerRuns(now)));
      expect(removed.reduce((sum, count) => sum + count, 0)).toBe(2999);
    });
  });

  describe('removeOldRateLimits', () => {
    const now = new Date('2027-01-10T01:00:00.000Z');
    const add = (bucket: string, ageMs: number) =>
      getPostgresDb().insert(rateLimits).values({ bucket, windowStart: new Date(now.getTime() - ageMs) });

    it('removes windows that started more than 24 hours ago', async () => {
      await add('lama', 24 * HOUR_MS + 1);
      await add('batas', 24 * HOUR_MS);
      await add('baru', HOUR_MS);
      expect(await removeOldRateLimits(now)).toBe(1);
      expect((await getPostgresDb().select().from(rateLimits)).map((row) => row.bucket).sort()).toEqual(['baru', 'batas']);
      expect(await removeOldRateLimits(now)).toBe(0);
    });

    it('does not wait for a row that another run holds', async () => {
      await add('dipegang', 30 * HOUR_MS);
      await add('bebas', 30 * HOUR_MS);
      const second = postgres(databaseUrl, { max: 1, onnotice: () => {} });
      try {
        await second.begin(async (sql) => {
          await sql`SELECT 1 FROM rate_limits WHERE bucket = 'dipegang' FOR UPDATE`;
          expect(await removeOldRateLimits(now)).toBe(1);
        });
      } finally {
        await second.end();
      }
      expect(await getPostgresDb().select().from(rateLimits).where(eq(rateLimits.bucket, 'dipegang'))).toHaveLength(1);
    });

    it('counts every row once when runs overlap', async () => {
      await getPostgresDb().execute(
        `INSERT INTO rate_limits SELECT 'b' || n, '2027-01-01T00:00:00Z' FROM generate_series(1, 5000) n`,
      );
      const removed = await Promise.all(Array.from({ length: 4 }, () => removeOldRateLimits(now)));
      expect(removed.reduce((sum, count) => sum + count, 0)).toBe(5000);
    });
  });
});
