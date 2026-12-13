import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { flushArticleRevalidationQueue, runDueArticleSchedules } from '@colonyhub/db';
import { revalidatePublicWeb } from '@/lib/revalidate-web';

export const dynamic = 'force-dynamic';

const DEFAULT_DEV_CRON_SECRET = 'colonyhub-dev-cron-secret';

function expectedCronSecret(): string | null {
  const configured = process.env.CRON_SECRET?.trim() || process.env.REVALIDATION_SECRET?.trim();
  const isProd = process.env.VERCEL_ENV === 'production';
  if (isProd) {
    const cronOnly = process.env.CRON_SECRET?.trim();
    if (!cronOnly || cronOnly === DEFAULT_DEV_CRON_SECRET) return null;
    return cronOnly;
  }
  return configured || DEFAULT_DEV_CRON_SECRET;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function extractCredential(request: Request): string | null {
  const auth = request.headers.get('authorization');
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim();
  }
  return request.headers.get('x-cron-secret')?.trim() || null;
}

async function handleTrigger(request: Request) {
  const correlationId = crypto.randomUUID();
  const expected = expectedCronSecret();
  if (!expected) {
    console.error('[cron/publish-scheduled] CRON_SECRET is not configured for production');
    return NextResponse.json(
      { ok: false, error: 'Scheduler secret is not configured.', correlationId },
      { status: 503 },
    );
  }

  const provided = extractCredential(request);
  if (!provided || !safeEqual(provided, expected)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized', correlationId }, { status: 401 });
  }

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
    const workerResult = await runDueArticleSchedules({
      now,
      workerId: `cron:${correlationId.slice(0, 8)}`,
    });
    const revalResult = await flushArticleRevalidationQueue((paths) => revalidatePublicWeb(paths));

    const summary = {
      event: 'articles.schedule_worker_run',
      correlationId,
      now: now.toISOString(),
      publishedCount: workerResult.published.length,
      failedCount: workerResult.failed.length,
      skipped: workerResult.skipped,
      revalidationSent: revalResult.sent,
      revalidationFailed: revalResult.failed,
    };
    if (workerResult.failed.length > 0 || revalResult.failed > 0) {
      console.error(`[cron/publish-scheduled] ${JSON.stringify(summary)}`);
    } else {
      console.info(`[cron/publish-scheduled] ${JSON.stringify(summary)}`);
    }

    return NextResponse.json({
      ok: true,
      ...summary,
      published: workerResult.published.map((p) => ({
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
