import { NextResponse } from 'next/server';
import { changeOwnPassword, consumeRateLimit } from '@colonyhub/db';
import { fail, guardAccountMutation, readFields } from '@/lib/account-api';
import { getSessionToken } from '@/lib/session';

const REFUSALS = {
  wrong_password: 'The current password is not correct.',
  same_password: 'Choose a password that differs from the current one.',
  weak_password:
    'Use 12 to 128 characters, without "colonyhub" and without the part of your email before the @.',
};

/** { currentPassword, newPassword }. Signs out every other device. */
export async function POST(request: Request) {
  const guarded = await guardAccountMutation(request, { allowPasswordChange: true });
  if (!guarded.ok) return guarded.response;
  const { user } = guarded;

  const rate = await consumeRateLimit(`password:${user.id}`, 10, 15 * 60);
  if (!rate.allowed) {
    const response = fail(429, 'Too many attempts. Wait a few minutes, then try again.');
    response.headers.set('Retry-After', String(rate.retryAfterSeconds));
    return response;
  }

  const body = await readFields(request);
  if (!body.ok) return body.response;
  const { currentPassword, newPassword } = body.fields;
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return fail(400, 'Enter your current password and a new one.');
  }

  const result = await changeOwnPassword({
    userId: user.id,
    currentPassword,
    newPassword,
    currentToken: (await getSessionToken()) ?? '',
  });
  if (!result.ok) return fail(422, REFUSALS[result.reason], result.reason);
  return NextResponse.json(result);
}
