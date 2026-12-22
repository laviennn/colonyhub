import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  changeOwnPassword,
  createRole,
  createUserAccount,
  generateSessionToken,
  listRoles,
  signIn,
  type MenuKey,
  type MenuPermissionFlags,
  type UserRecord,
} from '@colonyhub/db';

type Permissions = Partial<Record<MenuKey, Partial<MenuPermissionFlags>>>;

const PASSWORD = 'lampu hijau di teras 27';

/** Gives the test an empty JSON store of its own and returns the clean-up. */
export function openLocalStore(): () => void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'colonyhub-cc-test-'));
  process.env.COLONYHUB_LOCAL_DB_PATH = path.join(dir, 'store.json');
  return () => {
    delete process.env.COLONYHUB_LOCAL_DB_PATH;
    fs.rmSync(dir, { recursive: true, force: true });
  };
}

/** A real account with a real session, in whichever store is configured. */
export async function signInWith(
  access: Permissions | 'superadmin',
  options: { mustChangePassword?: boolean } = {},
): Promise<{ token: string; user: UserRecord }> {
  const suffix = crypto.randomUUID().slice(0, 8);
  const roles = await listRoles();
  const role =
    access === 'superadmin'
      ? roles.find((candidate) => candidate.slug === 'superadmin')!
      : await createRole({ name: `Peran ${suffix}`, permissions: access });
  const email = `akun-${suffix}@contoh.test`;
  const created = await createUserAccount({ email, displayName: 'Akun Contoh', roleId: role.id }, 'tes');
  if (!created.ok) throw new Error(created.reason);

  let password = created.temporaryPassword;
  if (!options.mustChangePassword) {
    const changed = await changeOwnPassword({
      userId: created.user.id,
      currentPassword: password,
      newPassword: PASSWORD,
      currentToken: '',
    });
    if (!changed.ok) throw new Error(changed.reason);
    password = PASSWORD;
  }
  const { raw, hash } = generateSessionToken();
  const user = await signIn({ email, password, tokenHash: hash, ttlDays: 1, deviceLabel: null });
  if (!user) throw new Error('The test account could not sign in.');
  return { token: raw, user };
}
