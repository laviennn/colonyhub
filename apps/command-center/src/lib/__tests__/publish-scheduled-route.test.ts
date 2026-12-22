import fs from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/cron/publish-scheduled/route';
import { openLocalStore } from './accounts-fixture';

const URL = 'http://cc.test/api/cron/publish-scheduled';
const DEV_SECRET = 'colonyhub-dev-cron-secret';
const EXAMPLE_SECRET = fs
  .readFileSync(new globalThis.URL('../../../../../.env.example', import.meta.url), 'utf8')
  .match(/^CRON_SECRET=(.+)$/m)![1]!;

let cleanUp: () => void;
beforeAll(() => {
  cleanUp = openLocalStore();
});
afterAll(() => cleanUp());
beforeEach(() => {
  for (const name of ['DATABASE_URL', 'CRON_SECRET', 'REVALIDATION_SECRET', 'VERCEL_ENV']) vi.stubEnv(name, '');
  for (const method of ['error', 'info'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Env = Partial<Record<'CRON_SECRET' | 'REVALIDATION_SECRET' | 'VERCEL_ENV', string>>;
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });

it.each<[string, Env, Record<string, string>, number]>([
  ['no secret', { CRON_SECRET: 'rahasia' }, {}, 401],
  ['a wrong secret', { CRON_SECRET: 'rahasia' }, bearer('rahasib'), 401],
  ['a longer secret', { CRON_SECRET: 'rahasia' }, bearer('rahasia-lain'), 401],
  ['an empty secret', { CRON_SECRET: 'rahasia' }, bearer(''), 401],
  ['the secret as basic auth', { CRON_SECRET: 'rahasia' }, { authorization: 'Basic rahasia' }, 401],
  ['a wrong bearer next to the right header', { CRON_SECRET: 'rahasia' }, { ...bearer('salah'), 'x-cron-secret': 'rahasia' }, 401],
  ['the right bearer', { CRON_SECRET: ' rahasia ' }, bearer('rahasia'), 200],
  ['the right header', { CRON_SECRET: 'rahasia' }, { 'x-cron-secret': 'rahasia' }, 200],
  ['the revalidation secret, outside production', { REVALIDATION_SECRET: 'cadangan' }, bearer('cadangan'), 200],
  ['the development secret, outside production', {}, bearer(DEV_SECRET), 200],
  ['the right bearer in production', { CRON_SECRET: 'rahasia', VERCEL_ENV: 'production' }, bearer('rahasia'), 200],
  ['the development secret in production', { VERCEL_ENV: 'production' }, bearer(DEV_SECRET), 503],
  ['a configured development secret in production', { CRON_SECRET: DEV_SECRET, VERCEL_ENV: 'production' }, bearer(DEV_SECRET), 503],
  ['the example value in production', { CRON_SECRET: EXAMPLE_SECRET, VERCEL_ENV: 'production' }, bearer(EXAMPLE_SECRET), 503],
  ['the example value outside production', { CRON_SECRET: EXAMPLE_SECRET }, bearer(EXAMPLE_SECRET), 200],
  ['only a revalidation secret in production', { REVALIDATION_SECRET: 'cadangan', VERCEL_ENV: 'production' }, bearer('cadangan'), 503],
])('answers %s', async (_name, env, headers, status) => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  for (const [method, handler] of Object.entries({ GET, POST })) {
    const response = await handler(new Request(URL, { method, headers }));
    expect(response.status).toBe(status);
    const body = await response.json();
    expect(body.correlationId).toMatch(/^[0-9a-f-]{36}$/);
    if (status === 200) expect(body).toMatchObject({ ok: true, publishedCount: 0, failedCount: 0, published: [] });
    if (status === 401) expect(body).toMatchObject({ ok: false, error: 'Unauthorized' });
    if (status === 503) expect(body).toMatchObject({ ok: false, error: 'Scheduler secret is not configured.' });
  }
});
