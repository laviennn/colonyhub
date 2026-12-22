import { setUserStatus } from '@colonyhub/db';
import { fail, guardSuperadminMutation, noStore, readFields } from '@/lib/account-api';

/** { status: 'active' | 'disabled' }. Enabling answers with a new temporary password, once. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guarded = await guardSuperadminMutation(request);
  if (!guarded.ok) return guarded.response;
  const body = await readFields(request);
  if (!body.ok) return body.response;
  const { status } = body.fields;
  if (status !== 'active' && status !== 'disabled') return fail(400, 'status must be active or disabled.');

  const result = await setUserStatus((await params).id, status, guarded.user.id);
  if (!result.ok) {
    if (result.reason === 'not_found') return fail(404, 'Account not found.', result.reason);
    return fail(
      409,
      result.reason === 'self'
        ? 'You cannot disable your own account.'
        : 'This is the last active Super Admin. Give another account that role first.',
      result.reason,
    );
  }
  return noStore({ user: result.user, temporaryPassword: result.temporaryPassword });
}
