import type { AdminMenuDefinition, MenuPermissionFlags, RoleRecord } from '@colonyhub/db';
import { Api, type ApiAnswer } from './api';
import { ROLES, shareAccounts, type Account, type Accounts, type Role } from './roles';
import { FIRST_ADMIN_EMAIL, PASSWORD } from './settings';

/** Makes one account per role through the same requests as the Settings and Account pages. */
export default async function globalSetup(): Promise<void> {
  const admin = new Api();
  await admin.signIn(FIRST_ADMIN_EMAIL, PASSWORD);
  const { menus, roles } = expectOk(await admin.get('/api/roles'), 'reading the roles') as {
    menus: AdminMenuDefinition[];
    roles: RoleRecord[];
  };

  const accounts: Partial<Accounts> = {};
  for (const role of Object.keys(ROLES) as Role[]) {
    const roleId =
      ROLES[role] === 'superadmin'
        ? roles.find(({ slug }) => slug === 'superadmin')!.id
        : await createRole(admin, menus, role);
    accounts[role] = await createAccount(admin, role, roleId);
  }
  shareAccounts(accounts as Accounts);
}

/** Settings sends the whole matrix: every menu with every flag. */
async function createRole(admin: Api, menus: AdminMenuDefinition[], role: Role): Promise<string> {
  const none: MenuPermissionFlags = { view: false, create: false, edit: false, publish: false, delete: false };
  const grants: Partial<Record<string, Partial<MenuPermissionFlags>>> = { ...(ROLES[role] as object) };
  const permissions = Object.fromEntries(menus.map(({ key }) => [key, { ...none, ...grants[key] }]));
  const answer = await admin.send('POST', '/api/roles', {
    body: { name: `Uji ${role}`, description: null, permissions },
  });
  return expectOk(answer, `creating the role ${role}`).role.id;
}

/** The new account signs in with its temporary password and replaces it. That session stays open. */
async function createAccount(admin: Api, role: Role, roleId: string): Promise<Account> {
  const email = `${role.toLowerCase()}@contoh.test`;
  const answer = await admin.send('POST', '/api/users', { body: { email, displayName: `Uji ${role}`, roleId } });
  const { user, temporaryPassword } = expectOk(answer, `creating the account ${role}`);
  const member = new Api();
  await member.signIn(email, temporaryPassword);
  const changed = await member.send('POST', '/api/account/password', {
    body: { currentPassword: temporaryPassword, newPassword: PASSWORD },
  });
  expectOk(changed, `replacing the temporary password of ${role}`);
  return { userId: user.id, email, token: member.sessionToken };
}

/** Only the status and the code go in the message, because some of these answers hold a password. */
function expectOk({ status, body }: ApiAnswer, step: string) {
  if (status >= 300 || !body?.ok) throw new Error(`The setup stopped while ${step}: ${status} ${body?.code ?? ''}`);
  return body;
}
