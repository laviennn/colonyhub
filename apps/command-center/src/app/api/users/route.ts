import { createUserAccount } from '@colonyhub/db';
import { fail, guardSuperadminMutation, noStore, readFields } from '@/lib/account-api';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** { email, displayName, roleId }. The answer holds the temporary password, this one time only. */
export async function POST(request: Request) {
  const guarded = await guardSuperadminMutation(request);
  if (!guarded.ok) return guarded.response;
  const body = await readFields(request);
  if (!body.ok) return body.response;

  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const email = text(body.fields.email);
  const displayName = text(body.fields.displayName);
  const roleId = text(body.fields.roleId);
  if (!EMAIL_RE.test(email) || email.length > 254) return fail(400, 'Enter a valid email address.');
  if (!displayName || displayName.length > 120) return fail(400, 'Enter a name of up to 120 characters.');

  const result = await createUserAccount({ email, displayName, roleId }, guarded.user.email);
  if (!result.ok) {
    return result.reason === 'email_taken'
      ? fail(409, 'An account with this email already exists.', result.reason)
      : fail(422, 'Choose a role for this account.', result.reason);
  }
  return noStore({ user: result.user, temporaryPassword: result.temporaryPassword }, 201);
}
