import { NextResponse } from 'next/server';
import { assignUserRole } from '@colonyhub/db';
import { fail, guardSuperadminMutation, readFields } from '@/lib/account-api';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guarded = await guardSuperadminMutation(request);
  if (!guarded.ok) return guarded.response;
  const body = await readFields(request);
  if (!body.ok) return body.response;

  const roleId = typeof body.fields.roleId === 'string' ? body.fields.roleId.trim() : '';
  if (!roleId) return fail(400, 'roleId is required.');

  try {
    const updated = await assignUserRole((await params).id, roleId, guarded.user.email);
    if (!updated) return fail(404, 'User not found.');
    return NextResponse.json({ ok: true, user: updated });
  } catch (err) {
    return fail(400, err instanceof Error ? err.message : 'Failed to assign role.');
  }
}
