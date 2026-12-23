import type { MenuKey, MenuPermissionFlags } from '@colonyhub/db';

type Grants = Partial<Record<MenuKey, Partial<MenuPermissionFlags>>>;

/**
 * One signed-in account per entry. A new phase adds its own here and uses it with
 * `test.use({ role: 'name' })` or `as('name')`; the setup does the rest.
 */
export const ROLES = {
  superadmin: 'superadmin',
  noGrant: {},
  clientsView: { clients: { view: true } },
  clientsCreate: { clients: { view: true, create: true } },
  clientsEdit: { clients: { view: true, edit: true } },
  proposalsView: { proposals: { view: true } },
  /** None of the next ones may see clients. */
  proposalsCreate: { proposals: { view: true, create: true, edit: true } },
  proposalsSend: { proposals: { view: true, publish: true } },
  proposalsDelete: { proposals: { view: true, delete: true } },
  financeView: { finance: { view: true } },
  /** Makes drafts and expenses, and decides nothing. */
  financeCreate: { finance: { view: true, create: true, edit: true } },
  /** Runs projects and the team without seeing any amount. */
  projectsNoMoney: {
    projects: { view: true, create: true, edit: true, publish: true, delete: true },
    team: { view: true, create: true, edit: true, delete: true },
  },
  /** Writes articles and has no business menu. */
  insightsEditor: { insights: { view: true, create: true, edit: true } },
  /** Everything in Settings that a custom role can get. */
  settingsAll: { settings: { view: true, create: true, edit: true, delete: true } },
} as const satisfies Record<string, Grants | 'superadmin'>;

export type Role = keyof typeof ROLES;
export type Account = { userId: string; email: string; token: string };
export type Accounts = Record<Role, Account>;

const VARIABLE = 'BUSINESS_E2E_ACCOUNTS';

/** From the global setup to the workers. The tokens stay in memory: no file or report has them. */
export function shareAccounts(accounts: Accounts): void {
  process.env[VARIABLE] = JSON.stringify(accounts);
}

export function accountOf(role: Role): Account {
  const accounts = JSON.parse(process.env[VARIABLE] ?? '{}') as Partial<Accounts>;
  const account = accounts[role];
  if (!account) throw new Error(`No account was made for the role ${role}.`);
  return account;
}
