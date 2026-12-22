import { NextResponse } from 'next/server';
import { listSessions, revokeAllSessions, revokeSession } from '@colonyhub/db';
import { fail, guardAccountMutation, readFields } from '@/lib/account-api';
import { getSessionToken, requireApiUser } from '@/lib/session';

export async function GET() {
  const session = await requireApiUser();
  if (!session.ok) return session.response;
  const sessions = await listSessions(session.user.id, (await getSessionToken()) ?? '');
  return NextResponse.json({ ok: true, sessions });
}

/** { sessionId } signs out one of your devices, { others: true } all but this one. */
export async function DELETE(request: Request) {
  const guarded = await guardAccountMutation(request);
  if (!guarded.ok) return guarded.response;
  const body = await readFields(request);
  if (!body.ok) return body.response;
  const { sessionId, others } = body.fields;

  if (others === true) {
    const revokedSessions = await revokeAllSessions(guarded.user.id, await getSessionToken());
    return NextResponse.json({ ok: true, revokedSessions });
  }
  if (typeof sessionId !== 'string') return fail(400, 'sessionId is required.');
  if (!(await revokeSession(sessionId, guarded.user.id))) {
    return fail(404, 'That device is already signed out.');
  }
  return NextResponse.json({ ok: true, revokedSessions: 1 });
}
