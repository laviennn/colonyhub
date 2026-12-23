import { NextResponse } from 'next/server';
import { hasDatabaseUrl, isBusinessSuiteEnabled, setDigestEnabled } from '@colonyhub/db';
import { fail, guardAccountMutation, readFields } from '@/lib/account-api';

/** { enabled }. Whether you get the morning email; nobody can decide this for someone else. */
export async function PUT(request: Request) {
  if (!isBusinessSuiteEnabled() || !hasDatabaseUrl()) return fail(404, 'Tidak ditemukan.');
  const guarded = await guardAccountMutation(request);
  if (!guarded.ok) return guarded.response;
  const body = await readFields(request);
  if (!body.ok) return body.response;
  const { enabled } = body.fields;
  if (typeof enabled !== 'boolean') return fail(400, 'Pilihan tidak valid.');
  await setDigestEnabled(guarded.user.id, enabled);
  return NextResponse.json({ ok: true, enabled });
}
