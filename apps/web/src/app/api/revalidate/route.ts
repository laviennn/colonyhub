import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';

const DEFAULT_DEV_REVALIDATE_SECRET = 'colonyhub-dev-revalidate-secret';

/** The dev default is accepted only outside production; production refuses an unset or default secret. */
function expectedSecret(): string | null {
  const configured = process.env.REVALIDATION_SECRET?.trim();
  if (process.env.VERCEL_ENV === 'production' && (!configured || configured === DEFAULT_DEV_REVALIDATE_SECRET)) return null;
  return configured || DEFAULT_DEV_REVALIDATE_SECRET;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export async function POST(request: Request) {
  const expected = expectedSecret();
  if (!expected) {
    console.error('[revalidate] REVALIDATION_SECRET is not configured for production');
    return NextResponse.json({ ok: false, error: 'Revalidation is not configured.' }, { status: 503 });
  }
  const provided = request.headers.get('x-revalidation-secret');

  if (!provided || !safeEqual(provided, expected)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  let paths: string[] = [];
  let revalidateLayout = false;
  try {
    const body = (await request.json()) as { paths?: unknown; layout?: unknown };
    if (Array.isArray(body.paths)) {
      paths = body.paths
        .filter((p): p is string => typeof p === 'string' && /^\/[A-Za-z0-9/_.-]{0,200}$/.test(p))
        .slice(0, 100);
    }
    revalidateLayout = Boolean(body.layout);
  } catch {
    // Allow empty body to revalidate default paths
  }

  if (revalidateLayout) {
    revalidatePath('/', 'layout');
  }

  const targets = new Set<string>([
    '/',
    '/id',
    '/insights',
    '/id/insights',
    '/insights/feed.xml',
    '/id/insights/feed.xml',
    '/sitemap.xml',
    '/sitemaps/insights.xml',
    ...paths,
  ]);

  for (const target of targets) {
    revalidatePath(target);
  }

  return NextResponse.json({
    ok: true,
    revalidated: Array.from(targets),
    layout: revalidateLayout,
  });
}
