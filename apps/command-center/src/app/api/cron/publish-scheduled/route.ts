import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  flushArticleRevalidationQueue,
  recordWorkerRun,
  runDueArticleSchedules,
  type WorkerRunResult,
} from '@colonyhub/db';
import { authorizeCron, refuseCron } from '@/lib/cron-auth';
import { syncPublicShowcase } from '@/lib/public-showcase';
import { revalidatePublicWeb } from '@/lib/revalidate-web';

export const dynamic = 'force-dynamic';

async function handleTrigger(request: Request) {
  const correlationId = crypto.randomUUID();
  const access = authorizeCron(request);
  if (!access.ok) return refuseCron(access, 'publish-scheduled', correlationId);

  // Optional clock override allowed strictly outside production (for E2E/staging testing).
  let now = new Date();
  if (process.env.VERCEL_ENV !== 'production') {
    const nowParam = new URL(request.url).searchParams.get('now');
    if (nowParam) {
      const parsed = new Date(nowParam);
      if (!Number.isNaN(parsed.getTime())) now = parsed;
    }
  }

  try {
    let published: WorkerRunResult['published'] = [];
    const hasFailures = (run: { failedCount: number; revalidationFailed: number }) =>
      run.failedCount > 0 || run.revalidationFailed > 0;
    const summary = await recordWorkerRun(
      'publish-scheduled',
      async () => {
        const workerResult = await runDueArticleSchedules({
          now,
          workerId: `cron:${correlationId.slice(0, 8)}`,
        });
        const revalResult = await flushArticleRevalidationQueue((paths) => revalidatePublicWeb(paths));
        // Portfolio and testimonials that the site did not hear about when they changed.
        const showcase = await syncPublicShowcase();
        published = workerResult.published;
        return {
          event: 'articles.schedule_worker_run',
          correlationId,
          now: now.toISOString(),
          publishedCount: workerResult.published.length,
          failedCount: workerResult.failed.length,
          skipped: workerResult.skipped,
          revalidationSent: revalResult.sent + showcase.sent,
          revalidationFailed: revalResult.failed + showcase.failed,
        };
      },
      hasFailures,
    );
    if (hasFailures(summary)) {
      console.error(`[cron/publish-scheduled] ${JSON.stringify(summary)}`);
    } else {
      console.info(`[cron/publish-scheduled] ${JSON.stringify(summary)}`);
    }

    return NextResponse.json({
      ok: true,
      ...summary,
      published: published.map((p) => ({
        articleId: p.articleId,
        locale: p.locale,
        slug: p.slug,
        publishedAt: p.publishedAt,
      })),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Worker failed';
    console.error(`[cron/publish-scheduled] correlationId=${correlationId} error=${msg}`);
    return NextResponse.json(
      { ok: false, error: 'Scheduled publishing run failed.', correlationId },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  return handleTrigger(request);
}

export async function GET(request: Request) {
  return handleTrigger(request);
}
