import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { hasDatabaseUrl } from '../client';
import { getBusinessDb } from './runtime';
import { workerRuns } from './schema';

export type WorkerJob = (typeof workerRuns.$inferSelect)['job'];

/**
 * Runs a worker and keeps when it ran, how it ended and its summary. The summary is stored as it is, so
 * it may hold counts and names of jobs, never personal data or error messages. `hasFailed` says when a
 * run that did return still counts as an error.
 *
 * The row starts as an unfinished error, because the table has no status for a running job. A run that
 * is cut off therefore stays behind as an error without an end time.
 *
 * The record never stands in the way of the work: without a database, or when writing it fails, the
 * worker still runs. What the worker throws is passed on.
 */
export async function recordWorkerRun<T extends Record<string, unknown>>(
  job: WorkerJob,
  run: () => Promise<T>,
  hasFailed: (summary: T) => boolean = () => false,
): Promise<T> {
  const id = await attempt(job, async () => {
    const [row] = await getBusinessDb()
      .insert(workerRuns)
      .values({ job, startedAt: new Date(), status: 'error' })
      .returning({ id: workerRuns.id });
    return row!.id;
  });
  const finish = (status: 'ok' | 'error', summary: Record<string, unknown>) =>
    attempt(job, async () => {
      if (!id) return;
      const now = new Date();
      await getBusinessDb()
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

/** The last run that finished, whether it went well or not. */
export async function lastWorkerRun(job: WorkerJob): Promise<{ finishedAt: string; status: 'ok' | 'error' } | null> {
  const [run] = await getBusinessDb()
    .select({ finishedAt: workerRuns.finishedAt, status: workerRuns.status })
    .from(workerRuns)
    .where(and(eq(workerRuns.job, job), isNotNull(workerRuns.finishedAt)))
    .orderBy(desc(workerRuns.startedAt))
    .limit(1);
  return run ? { finishedAt: run.finishedAt!.toISOString(), status: run.status } : null;
}

/** The kind of an error. Its message can quote the data it failed on, so that is never kept. */
export function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown';
}

async function attempt<R>(job: WorkerJob, write: () => Promise<R>): Promise<R | null> {
  if (!hasDatabaseUrl()) return null;
  try {
    return await write();
  } catch (error) {
    console.error(`[worker] ${JSON.stringify({ event: 'worker_run_not_recorded', job, name: errorName(error) })}`);
    return null;
  }
}
