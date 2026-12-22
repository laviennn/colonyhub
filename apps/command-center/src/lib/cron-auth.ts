import crypto from 'node:crypto';
import { NextResponse } from 'next/server';

const DEFAULT_DEV_CRON_SECRET = 'colonyhub-dev-cron-secret';
/** Values from this repository, the second one from .env.example. Production needs one of its own. */
const SAMPLE_SECRETS = [DEFAULT_DEV_CRON_SECRET, 'dev-cron-secret-change-in-prod'];

function expectedCronSecret(): string | null {
  const configured = process.env.CRON_SECRET?.trim() || process.env.REVALIDATION_SECRET?.trim();
  const isProd = process.env.VERCEL_ENV === 'production';
  if (isProd) {
    const cronOnly = process.env.CRON_SECRET?.trim();
    if (!cronOnly || SAMPLE_SECRETS.includes(cronOnly)) return null;
    return cronOnly;
  }
  return configured || DEFAULT_DEV_CRON_SECRET;
}

/** Compares digests, because timingSafeEqual needs equal lengths and a length check would leak one. */
function safeEqual(a: string, b: string): boolean {
  const digest = (value: string) => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}

function extractCredential(request: Request): string | null {
  const auth = request.headers.get('authorization');
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim();
  }
  return request.headers.get('x-cron-secret')?.trim() || null;
}

type CronRefusal = { ok: false; status: 401 | 503 };

/** The secret arrives as a bearer token, which is how Vercel Cron sends it, or in `x-cron-secret`. */
export function authorizeCron(request: Request): { ok: true } | CronRefusal {
  const expected = expectedCronSecret();
  if (!expected) return { ok: false, status: 503 };
  const provided = extractCredential(request);
  return provided && safeEqual(provided, expected) ? { ok: true } : { ok: false, status: 401 };
}

/** The answer of a cron route to a call that authorizeCron refuses. */
export function refuseCron({ status }: CronRefusal, route: string, correlationId: string): NextResponse {
  if (status === 503) console.error(`[cron/${route}] CRON_SECRET is not configured for production`);
  const error = status === 503 ? 'Scheduler secret is not configured.' : 'Unauthorized';
  return NextResponse.json({ ok: false, error, correlationId }, { status });
}
