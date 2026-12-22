import { NextResponse } from 'next/server';
import {
  authenticateUser,
  consumeRateLimit,
  createSession,
  describeDevice,
  generateSessionToken,
  hashToken,
} from '@colonyhub/db';
import { readJsonBody } from '@/lib/request-guard';
import { getClientIp, setSessionCookie } from '@/lib/session';

const MAX_BODY_BYTES = 8 * 1024;

/** Every attempt counts, successful or not. Buckets hold a hash, so no email or address is stored. */
async function withinLimit(kind: 'ip' | 'email', value: string, limit: number, windowSeconds: number) {
  const override =
    process.env.VERCEL_ENV !== 'production'
      ? Number.parseInt(process.env.LOGIN_RATE_LIMIT ?? '', 10)
      : Number.NaN;
  const rate = await consumeRateLimit(
    `login:${kind}:${hashToken(value)}`,
    override > 0 ? override : limit,
    windowSeconds,
  );
  if (rate.allowed) return null;
  return NextResponse.json(
    { ok: false, error: 'Too many sign-in attempts. Wait a few minutes, then try again.' },
    { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } },
  );
}

export async function POST(request: Request) {
  const ipRefusal = await withinLimit('ip', getClientIp(request), 12, 60);
  if (ipRefusal) return ipRefusal;

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) return NextResponse.json({ ok: false, error: body.error }, { status: body.status });
  const input = (body.value ?? {}) as { email?: unknown; password?: unknown };
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  if (!email || !password) {
    return NextResponse.json(
      { ok: false, error: 'Email and password are required.' },
      { status: 400 },
    );
  }

  const emailRefusal = await withinLimit('email', email, 10, 5 * 60);
  if (emailRefusal) return emailRefusal;

  // One message for an unknown email, a wrong password and a disabled account.
  const user = await authenticateUser(email, password);
  if (!user) {
    return NextResponse.json(
      { ok: false, error: 'Invalid email or password.' },
      { status: 401 },
    );
  }

  const { raw, hash } = generateSessionToken();
  await createSession(user.id, hash, 7, describeDevice(request.headers.get('user-agent')));
  await setSessionCookie(raw, 7);

  return NextResponse.json({ ok: true, user });
}
