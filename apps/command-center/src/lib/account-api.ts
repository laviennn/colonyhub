import { NextResponse } from 'next/server';
import type { UserRecord } from '@colonyhub/db';
import { isSameOriginMutation, readJsonBody } from '@/lib/request-guard';
import { requireApiUser } from '@/lib/session';

const MAX_BODY_BYTES = 8 * 1024;

export function fail(status: number, error: string, code?: string): NextResponse {
  return NextResponse.json({ ok: false, error, ...(code ? { code } : {}) }, { status });
}

type Guarded = { ok: true; user: UserRecord } | { ok: false; response: NextResponse };

/** For changes to your own account. */
export async function guardAccountMutation(
  request: Request,
  options: { allowPasswordChange?: boolean } = {},
): Promise<Guarded> {
  const session = await requireApiUser(options);
  if (!session.ok) return session;
  if (!isSameOriginMutation(request)) {
    return { ok: false, response: fail(403, 'Cross-origin requests are not allowed.') };
  }
  return session;
}

/** For changes to anyone's account. Not a menu permission: it would let a role grant itself more. */
export async function guardSuperadminMutation(request: Request): Promise<Guarded> {
  const guarded = await guardAccountMutation(request);
  if (guarded.ok && !guarded.user.isSuperAdmin) {
    return { ok: false, response: fail(403, 'Forbidden: Super Admin access required.') };
  }
  return guarded;
}

export async function readFields(
  request: Request,
): Promise<{ ok: true; fields: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) return { ok: false, response: fail(body.status, body.error) };
  const fields = body.value && typeof body.value === 'object' ? (body.value as Record<string, unknown>) : {};
  return { ok: true, fields };
}

/** For the one response that carries a temporary password: nothing may keep a copy of it. */
export function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json({ ok: true, ...body }, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
