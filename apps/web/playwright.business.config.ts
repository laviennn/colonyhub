import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { CC_PORT, CC_URL, FIRST_ADMIN_EMAIL, PASSWORD, SERVER_ENV, WEB_PORT, WEB_URL } from './e2e-business/settings';

/**
 * The business suite: both apps with the switch on, on a Postgres database that every run wipes. Like
 * the old suite it uses an existing build, so build both apps first with the same NEXT_DIST_DIR.
 *
 * The guard on the database is in settings.ts and runs while this file loads. The wipe is not in this
 * file, because workers, --list and the UI mode load it too.
 */
// The same pinned runner as db:migrate and db:seed.
const prepare = `pnpm dlx tsx@4.23.15 "${path.join(__dirname, 'e2e-business/prepare-database.mts')}"`;
const start = (app: string, port: string) =>
  `pnpm --filter @colonyhub/${app} exec next start --hostname 127.0.0.1 --port ${port}`;

export default defineConfig({
  testDir: './e2e-business',
  outputDir: './test-results/business',
  globalSetup: './e2e-business/global-setup.ts',
  // One database, and little memory to spare on a laptop.
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL: CC_URL,
    channel: 'chrome',
    headless: true,
    // A trace records cookies, so it would hold sessions.
    trace: 'off',
    video: 'off',
  },
  // Started one after the other, so the database is ready before either server uses it.
  webServer: [
    {
      name: 'command-center',
      command: `${prepare} && ${start('command-center', CC_PORT)}`,
      url: `${CC_URL}/login`,
      reuseExistingServer: false,
      timeout: 90_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...SERVER_ENV, INITIAL_ADMIN_EMAIL: FIRST_ADMIN_EMAIL, INITIAL_ADMIN_PASSWORD: PASSWORD },
    },
    {
      name: 'web',
      command: start('web', WEB_PORT),
      url: `${WEB_URL}/`,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: SERVER_ENV,
    },
  ],
});
