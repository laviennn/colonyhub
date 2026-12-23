import { isDigestEnabled } from '@colonyhub/db';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { PUT } from '@/app/api/account/digest/route';
import { signInWith } from './accounts-fixture';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const put = (body: unknown, origin = 'http://cc.test') =>
  PUT(new Request('http://cc.test/api/account/digest', { method: 'PUT', headers: { origin }, body: JSON.stringify(body) }));

describe.skipIf(!databaseUrl)('the morning email option', () => {
  beforeEach(async () => {
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
    session.token = undefined;
    await resetBusinessTestDatabase(databaseUrl);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('changes your own account only, without any menu', async () => {
    expect((await put({ enabled: true })).status).toBe(401);
    const other = await signInWith({});
    const { token, user } = await signInWith({});
    session.token = token;
    expect((await put({ enabled: true, userId: other.user.id })).status).toBe(200);
    expect([await isDigestEnabled(user.id), await isDigestEnabled(other.user.id)]).toEqual([true, false]);
    expect((await put({ enabled: 'ya' })).status).toBe(400);
    expect((await put({ enabled: false }, 'https://lain.test')).status).toBe(403);
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '');
    expect((await put({ enabled: false })).status).toBe(404);
    expect(await isDigestEnabled(user.id)).toBe(true);
  });
});
