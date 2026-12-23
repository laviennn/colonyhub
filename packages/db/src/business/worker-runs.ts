import { and, desc, eq, inArray, isNotNull, lt, notInArray, sql } from 'drizzle-orm';
import { hasDatabaseUrl } from '../client';
import { getBusinessDb, type BusinessTx } from './runtime';
import { workerRuns } from './schema';

export type WorkerJob = (typeof workerRuns.$inferSelect)['job'];

/** The longest that one write to worker_runs may hold up a worker. */
const WRITE_LIMIT_MS = 3_000;
/** Postgres gives up a little earlier, so that the connection is free again when the worker goes on. */
const STATEMENT_LIMIT_MS = 2_500;
const RUNS_KEPT_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Runs a worker and keeps when it ran, how it ended and its summary. The summary is stored as it is, so
 * it may hold counts and names of jobs, never personal data or error messages. `hasFailed` says when a
 * run that did return still counts as an error.
 *
 * The row starts as an unfinished error, because the table has no status for a running job. A run that
 * is cut off therefore stays behind as an error without an end time.
 *
 * The record never stops the work: without a database, or when writing it fails or takes longer than 3
 * seconds, the worker still runs. What the worker throws is passed on.
 */
export async function recordWorkerRun<T extends Record<string, unknown>>(
  job: WorkerJob,
  run: () => Promise<T>,
  hasFailed: (summary: T) => boolean = () => false,
): Promise<T> {
  const id = await attempt(job, async (tx) => {
    const [row] = await tx
      .insert(workerRuns)
      .values({ job, startedAt: new Date(), status: 'error' })
      .returning({ id: workerRuns.id });
    return row!.id;
  });
  const finish = (status: 'ok' | 'error', summary: Record<string, unknown>) =>
    id &&
    attempt(job, async (tx) => {
      const now = new Date();
      await tx
        .update(workerRuns)
        .set({ status, summary, finishedAt: now, updatedAt: now })
        .where(eq(workerRuns.id, id));
    });

  let summary: T;
  try {
    summary = await run();
  } catch (error) {
    await finish('error', { error: errorName(error) });
    throw error;
  }
  await finish(hasFailed(summary) ? 'error' : 'ok', summary);
  return summary;
}

/** The last run that finished, whether it went well or not, unless `onlyOk` asks for one that did. */
export async function lastWorkerRun(
  job: WorkerJob,
  { onlyOk = false }: { onlyOk?: boolean } = {},
): Promise<{ finishedAt: string; status: 'ok' | 'error' } | null> {
  const [run] = await getBusinessDb()
    .select({ finishedAt: workerRuns.finishedAt, status: workerRuns.status })
    .from(workerRuns)
    .where(
      and(eq(workerRuns.job, job), isNotNull(workerRuns.finishedAt), onlyOk ? eq(workerRuns.status, 'ok') : undefined),
    )
    .orderBy(desc(workerRuns.startedAt))
    .limit(1);
  return run ? { finishedAt: run.finishedAt!.toISOString(), status: run.status } : null;
}

const DAILY_LIMIT_MS = 26 * 60 * 60 * 1000;

/** The daily jobs run every morning, so more than 26 hours without a good run means that one is missing. */
export async function isDailyWorkerLate(now: Date): Promise<boolean> {
  const last = await lastWorkerRun('business-daily', { onlyOk: true });
  return !last || now.getTime() - Date.parse(last.finishedAt) > DAILY_LIMIT_MS;
}

export type WorkerRunView = {
  job: WorkerJob;
  startedAt: string;
  /** Null for a run that is still busy, or that was cut off. */
  finishedAt: string | null;
  status: 'ok' | 'error';
  summary: Record<string, unknown>;
};

/** The latest run of each job that ever ran. */
export async function latestWorkerRuns(): Promise<WorkerRunView[]> {
  const rows = await getBusinessDb()
    .selectDistinctOn([workerRuns.job])
    .from(workerRuns)
    .orderBy(workerRuns.job, desc(workerRuns.startedAt));
  return rows.map(({ job, startedAt, finishedAt, status, summary }) => ({
    job,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt?.toISOString() ?? null,
    status,
    summary,
  }));
}

/**
 * Removes runs that started more than 90 days ago, except the last successful one of each job. Rows that
 * another cleanup holds are skipped.
 */
export async function removeOldWorkerRuns(now: Date): Promise<number> {
  const db = getBusinessDb();
  const lastSuccessful = db
    .selectDistinctOn([workerRuns.job], { id: workerRuns.id })
    .from(workerRuns)
    .where(eq(workerRuns.status, 'ok'))
    .orderBy(workerRuns.job, desc(workerRuns.startedAt));
  const old = db
    .select({ id: workerRuns.id })
    .from(workerRuns)
    .where(
      and(lt(workerRuns.startedAt, new Date(now.getTime() - RUNS_KEPT_MS)), notInArray(workerRuns.id, lastSuccessful)),
    )
    .for('update', { skipLocked: true });
  const removed = await db.delete(workerRuns).where(inArray(workerRuns.id, old));
  return removed.rowCount ?? 0;
}

/**
 * The kind of an error: its SQLSTATE when Postgres refused something, otherwise its name, with a code such
 * as ECONNREFUSED. The message can quote the data it failed on, so that is never kept. The class name of
 * a Postgres error says nothing in a production build, where it is shortened to a letter.
 */
export function errorName(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  const { code } = error as { code?: unknown };
  if (typeof code !== 'string') return error.name;
  if (/^(?=.*\d)[0-9A-Z]{5}$/.test(code)) return `SQLSTATE ${code}`;
  return /^[A-Z_]{1,40}$/.test(code) ? `${error.name} ${code}` : error.name;
}

/**
 * Waits no longer than `ms`, then throws a TimeoutError. The work itself is not stopped: it may still
 * finish later, and nobody hears about it.
 */
export async function withTimeLimit<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(Object.assign(new Error('The time limit has passed.'), { name: 'TimeoutError' }));
    }, ms);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

async function attempt<R>(job: WorkerJob, write: (tx: BusinessTx) => Promise<R>): Promise<R | null> {
  if (!hasDatabaseUrl()) return null;
  try {
    const written = getBusinessDb().transaction(async (tx) => {
      await tx.execute(sql.raw(`SET LOCAL statement_timeout = ${STATEMENT_LIMIT_MS}`));
      return write(tx);
    });
    return await withTimeLimit(written, WRITE_LIMIT_MS);
  } catch (error) {
    console.error(`[worker] ${JSON.stringify({ event: 'worker_run_not_recorded', job, name: errorName(error) })}`);
    return null;
  }
}
