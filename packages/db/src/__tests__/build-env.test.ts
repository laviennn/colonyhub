import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

type Task = { cache?: boolean; env?: string[]; outputs?: string[]; passThroughEnv?: string[] };
const turbo = JSON.parse(
  fs.readFileSync(new URL('../../../../turbo.json', import.meta.url), 'utf8'),
) as { tasks: Record<string, Task> };

describe('turbo build task', () => {
  // Static pages read the published settings while building. Turborepo drops undeclared variables,
  // and without DATABASE_URL every deploy silently ships the built-in WhatsApp number and no tracker IDs.
  it('passes the database URL to the build', () => {
    expect(turbo.tasks.build?.passThroughEnv).toContain('DATABASE_URL');
  });

  it('never replays a cached build, because the output depends on database content', () => {
    expect(turbo.tasks.build?.cache).toBe(false);
  });

  it('declares the dist directory and the business switch, and keeps the E2E build output', () => {
    expect(turbo.tasks.build?.env).toEqual(expect.arrayContaining(['NEXT_DIST_DIR', 'BUSINESS_SUITE_ENABLED']));
    expect(turbo.tasks.build?.outputs).toEqual(
      expect.arrayContaining(['.next-e2e/**', '!.next-e2e/cache/**']),
    );
  });
});

describe('turbo test task', () => {
  it('passes the test databases and CI, and never replays a result from a run that skipped them', () => {
    // Exact list: every Postgres test uses this one database, which must be local and disposable.
    expect(turbo.tasks.test?.passThroughEnv).toEqual(['BUSINESS_TEST_DATABASE_URL', 'CI']);
    expect(turbo.tasks.test?.cache).toBe(false);
  });
});

describe('drizzle-kit', () => {
  it('only generates SQL; schema changes reach a database through db:migrate', async () => {
    const { scripts } = JSON.parse(
      fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as { scripts: Record<string, string> };
    expect(Object.values(scripts).filter((script) => /drizzle-kit (?!generate)/.test(script))).toEqual([]);
    const { default: config } = await import('../../drizzle.config');
    expect(config).not.toHaveProperty('dbCredentials');
  });
});
