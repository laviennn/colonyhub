import { NextResponse } from 'next/server';
import { revokeAllSessions } from '@colonyhub/db';
import { guardSuperadminMutation } from '@/lib/account-api';
import { getSessionToken } from '@/lib/session';

/** Signs the account out everywhere; on your own account, everywhere but here. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guarded = await guardSuperadminMutation(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await params;
  const except = id === guarded.user.id ? await getSessionToken() : undefined;
  const revokedSessions = await revokeAllSessions(id, except, guarded.user.email);
  return NextResponse.json({ ok: true, revokedSessions });
}
