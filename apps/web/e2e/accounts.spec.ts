import { expect, test, type APIRequestContext } from '@playwright/test';

const CC_URL = `http://127.0.0.1:${process.env.E2E_CC_PORT || '3101'}`;
const ADMIN = { email: 'admin@colonyhub.local', password: 'colonyhub-admin-dev' };
const EDITOR = { email: 'editor@colonyhub.local', password: 'colonyhub-editor-dev' };
const sameOrigin = { origin: CC_URL };

const login = (request: APIRequestContext, data: { email: string; password: string }) =>
  request.post(`${CC_URL}/api/auth/login`, { data });

async function createAccount(admin: APIRequestContext, email: string) {
  const { roles } = await (await admin.get(`${CC_URL}/api/roles`)).json();
  const res = await admin.post(`${CC_URL}/api/users`, {
    headers: sameOrigin,
    data: { email, displayName: 'Akun Contoh', roleId: roles.find((r: { slug: string }) => r.slug === 'editor').id },
  });
  expect(res.status()).toBe(201);
  expect(res.headers()['cache-control']).toContain('no-store');
  return (await res.json()) as { user: { id: string }; temporaryPassword: string };
}

test.describe('Admin accounts, passwords and sessions', () => {
  test('a new account must replace its temporary password before anything else works', async ({
    page,
    browser,
  }) => {
    await page.goto(`${CC_URL}/login`);
    await page.getByLabel('Email', { exact: true }).fill(ADMIN.email);
    await page.getByLabel('Password', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();

    await page.goto(`${CC_URL}/settings`);
    await page.getByRole('button', { name: '+ New account' }).click();
    const email = `contoh-${Date.now()}@contoh.test`;
    await page.getByLabel('Name', { exact: true }).fill('Akun Contoh Satu');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Role', { exact: true }).selectOption({ label: 'Editor' });
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText(`Temporary password for ${email}`)).toBeVisible();
    const temporaryPassword = (await page.locator('.cc-account-password').textContent())!;
    expect(temporaryPassword).toHaveLength(16);
    await page.reload();
    await expect(page.getByText(email)).toBeVisible();
    await expect(page.getByText(temporaryPassword)).toHaveCount(0);

    const context = await browser.newContext();
    const member = await context.newPage();
    expect((await login(context.request, { email, password: temporaryPassword })).status()).toBe(200);
    for (const path of ['/', '/articles', '/settings', '/changelog']) {
      await member.goto(`${CC_URL}${path}`);
      expect(new URL(member.url()).pathname).toBe('/account');
    }
    for (const path of ['articles', 'auth/me', 'settings', 'account/sessions']) {
      const res = await context.request.get(`${CC_URL}/api/${path}`);
      expect(res.status()).toBe(403);
      expect((await res.json()).code).toBe('password_change_required');
    }

    await member.getByLabel('Temporary password').fill(temporaryPassword);
    await member.getByLabel('New password').fill('Colonyhub-2027-aman');
    await member.getByRole('button', { name: 'Save new password' }).click();
    await expect(member.locator('.cc-alert--error')).toContainText('without "colonyhub"');
    await member.getByLabel('New password').fill('lampu hijau di teras 27');
    await member.getByRole('button', { name: 'Save new password' }).click();
    await expect(member.getByText('Password changed.')).toBeVisible();
    await expect(member.getByText('This device')).toBeVisible();
    await member.goto(`${CC_URL}/articles`);
    await expect(member.getByRole('heading', { name: 'Insights' })).toBeVisible();
    await context.close();
  });

  test('disabling an account ends its session, and every failed sign-in reads the same', async ({
    playwright,
  }) => {
    const admin = await playwright.request.newContext();
    const member = await playwright.request.newContext();
    await login(admin, ADMIN);
    const email = `nonaktif-${Date.now()}@contoh.test`;
    const { user, temporaryPassword } = await createAccount(admin, email);
    expect((await login(member, { email, password: temporaryPassword })).status()).toBe(200);

    const disabled = await admin.patch(`${CC_URL}/api/users/${user.id}/status`, {
      headers: sameOrigin,
      data: { status: 'disabled' },
    });
    expect(disabled.status()).toBe(200);
    expect((await member.get(`${CC_URL}/api/auth/me`)).status()).toBe(401);

    const answers = [];
    for (const attempt of [
      { email, password: temporaryPassword },
      { email: ADMIN.email, password: 'salah' },
      { email: 'tidak-ada@contoh.test', password: 'salah' },
    ]) {
      const res = await login(member, attempt);
      answers.push(`${res.status()} ${await res.text()}`);
    }
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toContain('401');
    await admin.dispose();
    await member.dispose();
  });

  test('account changes need a superadmin and a same-origin request', async ({ playwright }) => {
    const admin = await playwright.request.newContext();
    const editor = await playwright.request.newContext();
    await login(admin, ADMIN);
    await login(editor, EDITOR);
    const me = (await (await admin.get(`${CC_URL}/api/auth/me`)).json()).user.id as string;

    const calls = [
      ['post', 'users', {}],
      ['patch', `users/${me}/status`, { status: 'disabled' }],
      ['post', `users/${me}/reset-password`, {}],
      ['delete', `users/${me}/sessions`, {}],
      ['patch', `users/${me}/role`, { roleId: 'x' }],
    ] as const;
    for (const [method, path, data] of calls) {
      const url = `${CC_URL}/api/${path}`;
      expect((await editor[method](url, { headers: sameOrigin, data })).status(), `editor ${path}`).toBe(403);
      expect(
        (await admin[method](url, { headers: { origin: 'https://contoh.test' }, data })).status(),
        `other origin ${path}`,
      ).toBe(403);
    }
    // The only superadmin cannot lock everyone out.
    const self = await admin.patch(`${CC_URL}/api/users/${me}/status`, {
      headers: sameOrigin,
      data: { status: 'disabled' },
    });
    expect([self.status(), (await self.json()).code]).toEqual([409, 'last_superadmin']);
    await admin.dispose();
    await editor.dispose();
  });
});
