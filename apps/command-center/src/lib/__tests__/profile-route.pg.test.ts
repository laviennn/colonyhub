import crypto from 'node:crypto';
import type { BusinessProfileInput } from '@colonyhub/content/business';
import { businessAudit, getBusinessProfile, getPostgresDb, saveBusinessProfile, type MenuPermissionFlags } from '@colonyhub/db';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, PATCH } from '@/app/api/business/profile/route';
import SettingsPage from '@/app/settings/page';
import { openLocalStore, signInWith } from './accounts-fixture';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`);
  },
  usePathname: () => '/settings',
  useRouter: () => ({}),
}));

const ORIGIN = 'http://cc.test';
const op = () => crypto.randomUUID();
const ACCOUNT = { bank: 'Bank Contoh', number: '1234567890', holder: 'PT Contoh Satu' };
const profile = (overrides: Partial<BusinessProfileInput> = {}): BusinessProfileInput => ({
  legalName: 'PT Contoh Satu',
  address: 'Jalan Contoh 1',
  email: 'tagihan@contoh.test',
  phone: '021 555 0100',
  taxId: null,
  bankAccounts: [ACCOUNT],
  documentFooter: { id: '', en: '' },
  ...overrides,
});

async function call(body?: unknown) {
  const response = await (body === undefined ? GET : PATCH)(
    new Request(`${ORIGIN}/api/business/profile`, {
      method: body === undefined ? 'GET' : 'PATCH',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve({}) },
  );
  return { status: response.status, body: await response.json() };
}
const save = (expectedRevision: number, patch: unknown = profile(), more: Record<string, unknown> = { confirmBankChange: true }) =>
  call({ operationId: op(), expectedRevision, patch, ...more });
const page = async () => renderToStaticMarkup(await SettingsPage());

const EVERY_FLAG: MenuPermissionFlags = { view: true, create: true, edit: true, publish: true, delete: true };
/** As close to a superadmin as a custom role can get. */
const ALMOST_ALL = { settings: EVERY_FLAG, finance: EVERY_FLAG, clients: EVERY_FLAG, proposals: EVERY_FLAG };

describe.skipIf(!databaseUrl)('business profile in Settings', () => {
  beforeAll(() => {
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
    vi.stubEnv('DATABASE_URL', databaseUrl);
  });
  beforeEach(async () => {
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
    await resetBusinessTestDatabase(databaseUrl);
    session.token = (await signInWith('superadmin')).token;
  });
  afterAll(() => vi.unstubAllEnvs());

  const fill = async () => {
    const { user } = await signInWith('superadmin');
    await saveBusinessProfile(profile(), 0, { userId: user.id, label: user.email, correlationId: 'tes' }, op(), {
      confirmBankChange: true,
    });
  };

  it('lets a superadmin read, make and change it', async () => {
    expect(await call()).toEqual({ status: 200, body: { ok: true, value: null } });
    expect(await save(0)).toMatchObject({ status: 200, body: { value: { ...profile(), revision: 1 } } });
    expect(await save(1, profile({ phone: '021 555 0101' }))).toMatchObject({ body: { value: { revision: 2 } } });
    expect(await save(0)).toMatchObject({ status: 409, body: { code: 'conflict', currentRevision: 2 } });
    expect(await call()).toMatchObject({ body: { value: { phone: '021 555 0101', revision: 2 } } });
  });

  it('changes a bank account only with the confirmation', async () => {
    const unconfirmed = { status: 422, body: { ok: false, code: 'bank_change_unconfirmed' } };
    const other = { ...ACCOUNT, number: '1234567899' };
    for (const more of [{}, { confirmBankChange: false }]) {
      const answer = await save(0, profile(), more);
      expect(answer).toMatchObject(unconfirmed);
      expect(JSON.stringify(answer.body)).not.toContain(ACCOUNT.number);
    }
    expect(await getBusinessProfile()).toBeNull();
    // The refused request can be sent again with the confirmation, under the same id.
    const request = { operationId: op(), expectedRevision: 0, patch: profile() };
    expect(await call(request)).toMatchObject(unconfirmed);
    expect((await call({ ...request, confirmBankChange: true })).status).toBe(200);

    expect(await save(1, profile({ bankAccounts: [other] }), {})).toMatchObject(unconfirmed);
    expect(await getBusinessProfile()).toMatchObject({ bankAccounts: [ACCOUNT], revision: 1 });
    expect((await save(1, profile({ phone: '021 555 0101' }), {})).status).toBe(200);
    expect((await save(2, profile({ bankAccounts: [other, ACCOUNT] }))).status).toBe(200);
    expect((await save(3, profile({ bankAccounts: [ACCOUNT, other] }), {})).status).toBe(200);
    expect((await save(4, profile(), { confirmBankChange: 'ya' })).status).toBe(400);
  });

  it('names every field that has to be corrected', async () => {
    const answer = await save(0, { ...profile({ legalName: '', bankAccounts: [{ ...ACCOUNT, number: '12' }] }), extra: 1 });
    expect(answer.status).toBe(400);
    expect(Object.keys(answer.body.issues).sort()).toEqual([
      'patch.bankAccounts.0.number',
      'patch.extra',
      'patch.legalName',
    ]);
    expect((await save(0, { ...profile(), phone: undefined })).body.issues).toEqual({ 'patch.phone': 'Required.' });
    expect((await save(-1)).status).toBe(400);
    expect(await getBusinessProfile()).toBeNull();
  });

  it.each([
    ['a role with every permission in Settings and Finance', ALMOST_ALL],
    ['a role that may only look at Settings', { settings: { view: true } }],
    ['a role without permissions', {}],
  ])('refuses %s, and writes that down', async (_name, grants) => {
    await fill();
    session.token = (await signInWith(grants)).token;
    for (const answer of [await call(), await save(1, profile({ phone: '021 9999' }))]) {
      expect([answer.status, answer.body.code]).toEqual([403, 'forbidden']);
      expect(JSON.stringify(answer.body)).not.toContain(ACCOUNT.number);
    }
    expect(await getBusinessProfile()).toMatchObject({ phone: '021 555 0100', revision: 1 });
    const denied = (await getPostgresDb().select().from(businessAudit)).filter(({ result }) => result === 'denied');
    expect(denied).toHaveLength(2);
    expect(denied[0]!.fields).toContain('superadmin');
  });

  it('answers nobody without a session', async () => {
    session.token = undefined;
    expect((await call()).status).toBe(401);
    expect((await save(0)).status).toBe(401);
    await expect(page()).rejects.toThrow('redirect /login');
  });

  it('shows the panel and its data to a superadmin only', async () => {
    expect(await page()).toContain('The business profile is empty');
    await fill();
    const html = await page();
    expect(html).toContain('Business profile');
    expect(html).toContain(ACCOUNT.number);

    for (const grants of [ALMOST_ALL, { settings: { view: true } }]) {
      session.token = (await signInWith(grants)).token;
      const theirs = await page();
      expect(theirs).toContain('Editorial Authors');
      expect(theirs).not.toContain('Business profile');
      expect(theirs).not.toContain(ACCOUNT.number);
    }
  });

  it('does not exist while the suite is switched off, not even for a superadmin', async () => {
    await fill();
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '');
    expect((await call()).status).toBe(404);
    expect((await save(1)).status).toBe(404);
    const html = await page();
    expect(html).toContain('Editorial Authors');
    expect(html).not.toContain('Business profile');
    expect(html).not.toContain(ACCOUNT.number);
    expect(await getBusinessProfile()).toMatchObject({ revision: 1 });
  });
});

it('Settings still opens without a database and says what the profile needs', async () => {
  vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
  vi.stubEnv('DATABASE_URL', '');
  const cleanUp = openLocalStore();
  try {
    session.token = (await signInWith('superadmin')).token;
    const html = await page();
    expect(html).toContain('Editorial Authors');
    expect(html).toContain('A database is needed');
  } finally {
    cleanUp();
    vi.unstubAllEnvs();
  }
});
