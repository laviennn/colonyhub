import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { getPostgresDb } from '@colonyhub/db';
import { Api, SESSION_COOKIE } from './api';
import { data } from './data';
import { accountOf, type Role } from './roles';
import { databaseUrl } from './settings';

export { expect } from '@playwright/test';
export { uniqueName, uniqueWhatsapp } from './data';
export type { Role } from './roles';

/** What a browser gets that is signed in with this role. Any port of 127.0.0.1 accepts it. */
export const sessionOf = (role: Role) => ({
  origins: [],
  cookies: [
    {
      name: SESSION_COOKIE,
      value: accountOf(role).token,
      domain: '127.0.0.1',
      path: '/',
      expires: -1,
      httpOnly: true,
      secure: false,
      sameSite: 'Lax' as const,
    },
  ],
});

type Options = {
  /** Whose session `page` and `api` have. `null` is nobody. Set it with `test.use({ role })`. */
  role: Role | null;
};
type Fixtures = {
  /** The API with the session of `role`. */
  api: Api;
  /** The API with the session of another role. */
  as: (role: Role | null) => Api;
  data: typeof data;
  /** Errors of the page itself, and dialogs it opened. Must be empty when the test ends. */
  pageProblems: string[];
};

const apiOf = (role: Role | null) => new Api(role ? accountOf(role).token : undefined);

export const test = base.extend<Options & Fixtures, { database: typeof data }>({
  role: ['superadmin', { option: true }],
  storageState: ({ role }, provide) => provide(role ? sessionOf(role) : { cookies: [], origins: [] }),
  api: ({ role }, provide) => provide(apiOf(role)),
  as: ({}, provide) => provide(apiOf),
  data: ({ database }, provide) => provide(database),
  /** The connection of this worker, for `data` only. */
  database: [
      async ({}, provide) => {
      process.env.DATABASE_URL = databaseUrl;
      await provide(data);
      await getPostgresDb().$client.end();
    },
    { scope: 'worker' },
  ],
  pageProblems: [
    async ({ page }, provide) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('dialog', async (dialog) => {
        problems.push(`dialog: ${dialog.message()}`);
        await dialog.dismiss();
      });
      await provide(problems);
      expect(problems, 'errors on the page').toEqual([]);
    },
    { auto: true },
  ],
});

/** Opens a page and waits until its buttons work. */
export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'networkidle' });
}

/** Clicks, then waits for the panel or dialog to be open and to have the page behind it inert. */
export async function openPanel(page: Page, opener: Locator, title: string): Promise<Locator> {
  await opener.click();
  await expect(page.locator('.cc-shell')).toHaveAttribute('inert');
  const panel = page.getByRole('dialog', { name: title, exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

export async function expectPanelClosed(page: Page): Promise<void> {
  await expect(page.locator('.cc-panel')).toHaveCount(0);
  await expect(page.locator('.cc-shell')).not.toHaveAttribute('inert');
}

/** The message at the bottom of the screen after a save. */
export const noticeOf = (page: Page): Locator => page.locator('.cc-notice');

export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const [content, screen] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(content).toBeLessThanOrEqual(screen!);
}

/** Lets the server store the next change of this address, then loses its answer on the way back. */
export async function loseNextAnswer(page: Page, address: string, method = 'POST'): Promise<void> {
  let isLost = false;
  await page.route(address, async (route) => {
    if (isLost || route.request().method() !== method) return route.fallback();
    isLost = true;
    // Its own error would list the headers of the request, and so the session.
    await route.fetch().catch(() => {
      throw new Error(`${method} ${address} got no answer to lose.`);
    });
    await route.abort('connectionreset');
  });
}
