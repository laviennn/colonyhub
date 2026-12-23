import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { assertDisposableDatabase } from '@colonyhub/db/business/disposable';

/**
 * Loaded by the config, before anything connects, and again by every worker. A wrong database stops the
 * run here instead of skipping tests, because skipped tests look like passing ones.
 */
export const databaseUrl = process.env.BUSINESS_E2E_DATABASE_URL?.trim() ?? '';
if (!databaseUrl) {
  throw new Error(
    'BUSINESS_E2E_DATABASE_URL is not set. Point it at a local database that may be wiped, for example postgres://localhost:5432/colonyhub_e2e_test.',
  );
}
try {
  assertDisposableDatabase(databaseUrl, '_e2e_test');
} catch {
  // Without the reason of the driver or the value itself, which can hold a password.
  throw new Error(
    'BUSINESS_E2E_DATABASE_URL must be a database on localhost whose name ends in _e2e_test. This suite wipes it, and the unit tests use another one.',
  );
}

export const WEB_PORT = process.env.BUSINESS_E2E_WEB_PORT || '3200';
export const CC_PORT = process.env.BUSINESS_E2E_CC_PORT || '3201';
export const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;
export const CC_URL = `http://127.0.0.1:${CC_PORT}`;

/** For every server of this suite, also the ones a spec starts itself with other settings on top. */
export const SERVER_ENV: Record<string, string> = {
  BUSINESS_SUITE_ENABLED: '1',
  DATABASE_URL: databaseUrl,
  PUBLIC_WEB_URL: WEB_URL,
  COMMAND_CENTER_URL: CC_URL,
  CRON_SECRET: 'e2e-test-cron-secret',
  // The defaults are tested in e2e/accounts.spec.ts.
  LOGIN_RATE_LIMIT: '60',
  // Empty wins over an .env.local, so no run can reach a real file store, mailbox or alert channel.
  BLOB_READ_WRITE_TOKEN: '',
  BLOB_PRIVATE_READ_WRITE_TOKEN: '',
  BLOB_PRIVATE_STORE_ID: '',
  BLOB_PUBLIC_READ_WRITE_TOKEN: '',
  BLOB_PUBLIC_STORE_ID: '',
  RESEND_API_KEY: '',
  DIGEST_FROM: '',
  OPS_ALERT_WEBHOOK_URL: '',
  OPS_ALERT_WEBHOOK_SECRET: '',
  VERCEL: '',
  VERCEL_ENV: '',
  COLONYHUB_FILES_DIR: path.join(os.tmpdir(), 'colonyhub-business-e2e-files'),
};

/** The first superadmin, which only creates the accounts of `ROLES`. */
export const FIRST_ADMIN_EMAIL = 'pertama@contoh.test';
/** New for every run, and handed to the workers in the environment, so it is in no file. */
export const PASSWORD = (process.env.BUSINESS_E2E_PASSWORD ??= crypto.randomBytes(16).toString('hex'));
