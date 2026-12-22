import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/session';

export async function GET() {
  const session = await requireApiUser();
  if (!session.ok) return session.response;
  const { user } = session;
  return NextResponse.json({ ok: true, user });
}
