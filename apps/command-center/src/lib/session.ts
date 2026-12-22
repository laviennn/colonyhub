import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { deleteSession, getSessionUser, type UserRecord } from '@colonyhub/db';

export const SESSION_COOKIE_NAME = 'colonyhub_cc_session';

export async function getSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE_NAME)?.value;
}

/** Whoever the session belongs to, even if they still have to replace a temporary password. */
export async function getCurrentUser(): Promise<UserRecord | null> {
  return getSessionUser(await getSessionToken());
}

/** For pages. Someone with a temporary password only gets as far as /account. */
export async function requireUser(options: { allowPasswordChange?: boolean } = {}): Promise<UserRecord> {
  const user = await getCurrentUser();
  if (!user) {
    redirect('/login');
  }
  if (user.mustChangePassword && !options.allowPasswordChange) {
    redirect('/account');
  }
  return user;
}

/** For API routes, with the same two refusals as requireUser. */
export async function requireApiUser(
  options: { allowPasswordChange?: boolean } = {},
): Promise<{ ok: true; user: UserRecord } | { ok: false; response: NextResponse }> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: 'Your session has expired. Sign in again.' },
        { status: 401 },
      ),
    };
  }
  if (user.mustChangePassword && !options.allowPasswordChange) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: 'password_change_required',
          error: 'Replace your temporary password on the Account page first.',
        },
        { status: 403 },
      ),
    };
  }
  return { ok: true, user };
}

export async function setSessionCookie(rawToken: string, ttlDays = 7): Promise<void> {
  const cookieStore = await cookies();
  const expires = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires,
  });
}

export async function clearSessionCookie(): Promise<void> {
  await deleteSession(await getSessionToken());
  (await cookies()).delete(SESSION_COOKIE_NAME);
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || '127.0.0.1';
}
