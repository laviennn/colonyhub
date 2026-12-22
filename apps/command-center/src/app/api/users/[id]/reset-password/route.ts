import { resetUserPassword } from '@colonyhub/db';
import { fail, guardSuperadminMutation, noStore } from '@/lib/account-api';

/** Ends every session of the account and answers with a temporary password, once. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guarded = await guardSuperadminMutation(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await params;
  if (id === guarded.user.id) return fail(409, 'Change your own password on the Account page.', 'self');

  const result = await resetUserPassword(id, guarded.user.email);
  if (!result.ok) {
    return result.reason === 'not_found'
      ? fail(404, 'Account not found.', result.reason)
      : fail(409, 'Enable this account first. It then gets a new temporary password.', result.reason);
  }
  return noStore({ temporaryPassword: result.temporaryPassword });
}
