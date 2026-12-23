import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { hasDatabaseUrl, recordWorkerRun } from '@colonyhub/db';
import { authorizeCron, refuseCron } from '@/lib/cron-auth';
import { DAILY_JOBS, runDailyJobs } from '@/lib/daily-jobs';
import { notifyDailyJobsFailure } from '@/lib/ops-alert';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Runs every daily job. When one of them fails the others still run, and the answer is 500: triggers
 * that retry on a server error then call again, which is safe because every job can be repeated.
 */
async function handleTrigger(request: Request) {
  const now = new Date();
  const correlationId = crypto.randomUUID();
  const access = authorizeCron(request);
  if (!access.ok) return refuseCron(access, 'business-daily', correlationId);
  if (!hasDatabaseUrl()) {
    return NextResponse.json(
      { ok: false, code: 'database_required', error: 'The daily jobs need DATABASE_URL.', correlationId },
      { status: 503 },
    );
  }

  const summary = await recordWorkerRun(
    'business-daily',
    async () => ({ correlationId, ...(await runDailyJobs(DAILY_JOBS, now)) }),
    ({ failedJobs }) => failedJobs.length > 0,
  );
  const ok = summary.failedJobs.length === 0;
  console[ok ? 'info' : 'error'](`[cron/business-daily] ${JSON.stringify(summary)}`);
  if (!ok) await notifyDailyJobsFailure({ failedJobs: summary.failedJobs, correlationId });
  return NextResponse.json({ ok, ...summary }, { status: ok ? 200 : 500 });
}

export async function POST(request: Request) {
  return handleTrigger(request);
}

export async function GET(request: Request) {
  return handleTrigger(request);
}
