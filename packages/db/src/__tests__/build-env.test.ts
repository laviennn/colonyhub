import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

type Task = { cache?: boolean; passThroughEnv?: string[] };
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
});
