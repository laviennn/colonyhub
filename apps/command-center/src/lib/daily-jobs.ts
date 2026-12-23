import { todayJakarta } from '@colonyhub/content/business';
import {
  errorName,
  expireProposals,
  generateRetainerDrafts,
  isBusinessSuiteEnabled,
  removeExpiredFiles,
  removeOldRateLimits,
  removeOldWorkerRuns,
  sendDailyDigests,
  withTimeLimit,
} from '@colonyhub/db';
import { renderDigest } from './digest-email';
import { getFileStore } from './file-store';
import { getAdminUrl, getMailer } from './mailer';

type JobCounts = Record<string, number>;

export type DailyJob = {
  name: string;
  /** Only cleanup runs while the business Command Center is switched off. */
  kind: 'cleanup' | 'business';
  /**
   * Must be safe to repeat on the same day, and to run twice at the same moment: every trigger runs
   * every job again. The counts are stored and sent back; `failed` above 0 makes the job count as failed.
   *
   * It gets 8 seconds, then it counts as failed and the next job starts. What it was doing is not
   * stopped, so it should do a limited amount per run and leave the rest for the next one.
   */
  run: (context: { now: Date; stopAt: number }) => Promise<JobCounts>;
};

/**
 * The route may take 60 seconds. Counted from the start of the request:
 * -  0 to  3  the entry in the worker log, at most
 * -  3 to 20  the jobs, 8 seconds each at most; what they leave of this goes to the files
 * - 20        no file is started any more; one that has just begun needs up to 30 seconds
 * - 53        every job still running counts as failed
 * - 56        the worker log is finished, at most
 * Keep all jobs before the files under 15 seconds together, or files have to wait for a later run.
 */
const JOB_LIMIT_MS = 8_000;
const START_FILES_UNTIL_MS = 20_000;
const JOBS_END_MS = 53_000;
const FILES_JOB = 'stored-files';

/** In the order they run. Files come last, because they can use up the time that is left. */
export const DAILY_JOBS: readonly DailyJob[] = [
  {
    name: 'expire-proposals',
    kind: 'business',
    run: async ({ now }) => ({ expired: await expireProposals(todayJakarta(now)) }),
  },
  {
    name: 'retainer-drafts',
    kind: 'business',
    run: ({ now }) => generateRetainerDrafts(todayJakarta(now)),
  },
  {
    // After the two above, because it tells about their drafts and expired proposals.
    name: 'morning-digest',
    kind: 'business',
    run: async ({ now }) => {
      const mailer = getMailer();
      if (!mailer) return { sent: 0 };
      return sendDailyDigests({ today: todayJakarta(now), now, mailer, adminUrl: getAdminUrl(), render: renderDigest });
    },
  },
  { name: 'rate-limits', kind: 'cleanup', run: async ({ now }) => ({ removed: await removeOldRateLimits(now) }) },
  { name: 'worker-runs', kind: 'cleanup', run: async ({ now }) => ({ removed: await removeOldWorkerRuns(now) }) },
  {
    name: FILES_JOB,
    kind: 'cleanup',
    run: ({ now, stopAt }) => removeExpiredFiles(now, getFileStore(), { stopAt }),
  },
];

export type DailyResult = { failedJobs: string[]; jobs: Record<string, JobCounts | { error: string }> };

/**
 * Runs the jobs one by one. One that fails or hangs is reported by name and does not stop the others.
 * `now` is the start of the request.
 */
export async function runDailyJobs(jobs: readonly DailyJob[], now: Date): Promise<DailyResult> {
  const stopAt = now.getTime() + START_FILES_UNTIL_MS;
  const result: DailyResult = { failedJobs: [], jobs: {} };
  for (const job of jobs) {
    if (job.kind === 'business' && !isBusinessSuiteEnabled()) continue;
    const timeLeft = now.getTime() + JOBS_END_MS - Date.now();
    if (timeLeft <= 0) {
      result.jobs[job.name] = { error: 'NotStarted' };
      result.failedJobs.push(job.name);
      continue;
    }
    const limit = job.name === FILES_JOB ? timeLeft : Math.min(timeLeft, JOB_LIMIT_MS);
    try {
      const counts = await withTimeLimit(job.run({ now, stopAt }), limit);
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
