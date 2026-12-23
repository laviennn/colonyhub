import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { CC_PORT, CC_URL, databaseUrl, FIRST_ADMIN_EMAIL, PASSWORD, WEB_PORT, WEB_URL } from './e2e-business/settings';

/**
 * The business suite: both apps with the switch on, on a Postgres database that every run wipes. Like
 * the old suite it uses an existing build, so build both apps first with the same NEXT_DIST_DIR.
 *
 * The guard on the database is in settings.ts and runs while this file loads. The wipe is not in this
 * file, because workers, --list and the UI mode load it too.
 */
const sharedEnv: Record<string, string> = {
  BUSINESS_SUITE_ENABLED: '1',
  DATABASE_URL: databaseUrl,
  PUBLIC_WEB_URL: WEB_URL,
  COMMAND_CENTER_URL: CC_URL,
  CRON_SECRET: 'e2e-test-cron-secret',
  // The defaults are tested in e2e/accounts.spec.ts.
  LOGIN_RATE_LIMIT: '60',
  // Empty wins over an .env.local, so no run can reach a real file store or alert channel.
  BLOB_READ_WRITE_TOKEN: '',
  BLOB_PRIVATE_READ_WRITE_TOKEN: '',
  BLOB_PRIVATE_STORE_ID: '',
  BLOB_PUBLIC_READ_WRITE_TOKEN: '',
  BLOB_PUBLIC_STORE_ID: '',
  OPS_ALERT_WEBHOOK_URL: '',
  VERCEL: '',
  VERCEL_ENV: '',
  COLONYHUB_FILES_DIR: path.join(os.tmpdir(), 'colonyhub-business-e2e-files'),
};

const prepare = `pnpm --filter @colonyhub/db exec tsx "${path.join(__dirname, 'e2e-business/prepare-database.mts')}"`;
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
      env: { ...sharedEnv, INITIAL_ADMIN_EMAIL: FIRST_ADMIN_EMAIL, INITIAL_ADMIN_PASSWORD: PASSWORD },
    },
    {
      name: 'web',
      command: start('web', WEB_PORT),
      url: `${WEB_URL}/`,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: sharedEnv,
    },
  ],
});
