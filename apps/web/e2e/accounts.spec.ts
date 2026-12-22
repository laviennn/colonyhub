import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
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

/** The shared server raises the sign-in limits for the other specs, so this one runs its own. */
test.describe('Default sign-in limits', () => {
  const dbPath = path.join(os.tmpdir(), `colonyhub-e2e-limits-${process.pid}.json`);
  let server: ChildProcess;
  let url = '';

  test.beforeAll(async ({ playwright }) => {
    const port = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, '127.0.0.1', () => {
        const free = (probe.address() as AddressInfo).port;
        probe.close(() => resolve(free));
      });
    });
    url = `http://127.0.0.1:${port}`;
    const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: '', COLONYHUB_LOCAL_DB_PATH: dbPath };
    delete env.LOGIN_RATE_LIMIT;
    // Its own process group, so that stopping it also stops the server that pnpm starts.
    server = spawn(
      'pnpm',
      ['--filter', '@colonyhub/command-center', 'exec', 'next', 'start', '--hostname', '127.0.0.1', '--port', `${port}`],
      { env, detached: true, stdio: 'ignore' },
    );
    const request = await playwright.request.newContext();
    await expect
      .poll(() => request.get(`${url}/login`).then((res) => res.status(), () => 0), { timeout: 30_000 })
      .toBe(200);
    await request.dispose();
  });

  test.afterAll(() => {
    if (server?.pid) process.kill(-server.pid, 'SIGTERM');
    fs.rmSync(dbPath, { force: true });
  });

  /** Both windows start on a whole minute; do not let one end halfway through a test. */
  async function awayFromWindowEnd() {
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 15_000) await new Promise((resolve) => setTimeout(resolve, left + 100));
  }
  const attempt = (request: APIRequestContext, ip: string, email: string, password = 'salah') =>
    request.post(`${url}/api/auth/login`, { headers: { 'x-forwarded-for': ip }, data: { email, password } });

  test('12 attempts per minute from one address', async ({ request }) => {
    await awayFromWindowEnd();
    for (let i = 1; i <= 12; i++) {
      expect((await attempt(request, '192.0.2.1', `orang-${i}@contoh.test`)).status(), `attempt ${i}`).toBe(401);
    }
    const refused = await attempt(request, '192.0.2.1', 'orang-13@contoh.test');
    expect(refused.status()).toBe(429);
    const retryAfter = Number(refused.headers()['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect((await attempt(request, '192.0.2.2', 'orang-13@contoh.test')).status()).toBe(401);
  });

  test('10 attempts per five minutes for one email, from any address', async ({ request }) => {
    await awayFromWindowEnd();
    for (let i = 1; i <= 10; i++) {
      const email = i % 2 ? EDITOR.email : EDITOR.email.toUpperCase();
      expect((await attempt(request, `198.51.100.${i}`, email)).status(), `attempt ${i}`).toBe(401);
    }
    // Also with the right password: otherwise the answer would tell a guesser it was right.
    const refused = await attempt(request, '198.51.100.11', EDITOR.email, EDITOR.password);
    expect(refused.status()).toBe(429);
    // The window is aligned to five minutes, so what is left of it is known.
    const left = 300 - (Math.floor(Date.now() / 1000) % 300);
    expect(Math.abs(Number(refused.headers()['retry-after']) - left)).toBeLessThanOrEqual(2);
    expect((await attempt(request, '198.51.100.11', ADMIN.email, ADMIN.password)).status()).toBe(200);
  });
});
