import { errorName, isBusinessSuiteEnabled, removeExpiredFiles, removeOldRateLimits } from '@colonyhub/db';
import { getFileStore } from './file-store';

type JobCounts = Record<string, number>;

export type DailyJob = {
  name: string;
  /** Only cleanup runs while the business Command Center is switched off. */
  kind: 'cleanup' | 'business';
  /**
   * Must be safe to repeat on the same day, and to run twice at the same moment: every trigger runs
   * every job again. The counts are stored and sent back; `failed` above 0 makes the job count as failed.
   */
  run: (context: { now: Date; stopAt: number }) => Promise<JobCounts>;
};

/**
 * The route may take 60 seconds, and removing one file up to 30. So no file is started after 25.
 */
const START_FILES_FOR_MS = 25_000;

/** In the order they run. Files come last, because they can use up the time that is left. */
export const DAILY_JOBS: readonly DailyJob[] = [
  { name: 'rate-limits', kind: 'cleanup', run: async ({ now }) => ({ removed: await removeOldRateLimits(now) }) },
  {
    name: 'stored-files',
    kind: 'cleanup',
    run: ({ now, stopAt }) => removeExpiredFiles(now, getFileStore(), { stopAt }),
  },
];

export type DailyResult = { failedJobs: string[]; jobs: Record<string, JobCounts | { error: string }> };

/** Runs the jobs one by one. One that fails is reported by name and does not stop the others. */
export async function runDailyJobs(jobs: readonly DailyJob[], now: Date): Promise<DailyResult> {
  const stopAt = Date.now() + START_FILES_FOR_MS;
  const result: DailyResult = { failedJobs: [], jobs: {} };
  for (const job of jobs) {
    if (job.kind === 'business' && !isBusinessSuiteEnabled()) continue;
    try {
      const counts = await job.run({ now, stopAt });
      result.jobs[job.name] = counts;
      if ((counts.failed ?? 0) > 0) result.failedJobs.push(job.name);
    } catch (error) {
      const name = errorName(error);
      console.error(`[cron/business-daily] ${JSON.stringify({ job: job.name, name })}`);
      result.jobs[job.name] = { error: name };
      result.failedJobs.push(job.name);
    }
  }
  return result;
}
