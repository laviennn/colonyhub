import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

const webPort = process.env.E2E_WEB_PORT || '3100';
const ccPort = process.env.E2E_CC_PORT || '3101';
const webUrl = `http://127.0.0.1:${webPort}`;

const e2eDbPath = path.join(os.tmpdir(), 'colonyhub-e2e-local-data.json');
// Workers load this config again; only the main runner may reset the store, or a worker starting
// mid-run would delete data other tests just wrote.
if (!process.env.TEST_WORKER_INDEX && fs.existsSync(e2eDbPath)) {
  fs.unlinkSync(e2eDbPath);
}

const sharedEnv: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  ),
  DATABASE_URL: '',
  COLONYHUB_LOCAL_DB_PATH: e2eDbPath,
  PUBLIC_WEB_URL: webUrl,
  CRON_SECRET: 'e2e-test-cron-secret',
  LOGIN_RATE_LIMIT: '60',
  INQUIRY_RATE_LIMIT: '5',
};

export default defineConfig({
  testDir: './e2e',
  // Specs share one local JSON store and live Next.js cache; run sequentially for deterministic state.
  workers: 1,
  timeout: 45_000,
  retries: 0,
  use: {
    baseURL: webUrl,
    channel: 'chrome',
    headless: true,
  },
  webServer: [
    {
      command: `pnpm exec next start --hostname 127.0.0.1 --port ${webPort}`,
      url: `${webUrl}/`,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: sharedEnv,
    },
    {
      command: `pnpm --filter @colonyhub/command-center exec next start --hostname 127.0.0.1 --port ${ccPort}`,
      url: `http://127.0.0.1:${ccPort}/login`,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: sharedEnv,
    },
  ],
});
