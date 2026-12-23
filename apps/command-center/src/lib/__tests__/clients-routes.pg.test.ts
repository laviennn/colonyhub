import crypto from 'node:crypto';
import { periodOf, shiftDate, shiftPeriod, todayJakarta } from '@colonyhub/content/business';
import {
  businessAudit,
  createQuickLead,
  getClient,
  getLead,
  getPostgresDb,
  saveAccessRecord,
  saveClient,
  saveRenewal,
  type Actor,
  type MenuPermissionFlags,
  type MutationResult,
} from '@colonyhub/db';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as anonymize from '@/app/api/business/clients/[id]/anonymize/route';
import * as revoke from '@/app/api/business/clients/[id]/access/[recordId]/revoke/route';
import * as access from '@/app/api/business/clients/[id]/access/route';
import * as contact from '@/app/api/business/clients/[id]/contacts/[contactId]/route';
import * as contactList from '@/app/api/business/clients/[id]/contacts/route';
import * as client from '@/app/api/business/clients/[id]/route';
import * as duplicates from '@/app/api/business/clients/duplicates/route';
import * as clientList from '@/app/api/business/clients/route';
import * as activities from '@/app/api/business/leads/[id]/activities/route';
import * as lead from '@/app/api/business/leads/[id]/route';
import * as funnel from '@/app/api/business/leads/funnel/route';
import * as leadList from '@/app/api/business/leads/route';
import * as extend from '@/app/api/business/renewals/[id]/extend/route';
import * as renewal from '@/app/api/business/renewals/[id]/route';
import * as renewalList from '@/app/api/business/renewals/route';
import type { RouteHandler } from '@/lib/business-route';
import { signInWith } from './accounts-fixture';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const ORIGIN = 'http://cc.test';
const op = () => crypto.randomUUID();
const today = todayJakarta();
const sql = (statement: string) => getPostgresDb().execute(statement);

type Call = { params?: Record<string, string>; body?: unknown; query?: string; search?: string };

async function call(handler: RouteHandler, { params = {}, body, query = '', search }: Call = {}) {
  const response = await handler(
    new Request(`${ORIGIN}/api/business/contoh${query}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        ...(search === undefined ? {} : { 'x-search': encodeURIComponent(search) }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve(params) },
  );
  return { status: response.status, body: await response.json() };
}

const quick = (overrides: Record<string, unknown> = {}) => ({
  clientName: 'PT Contoh Satu',
  contact: '0812-3456-7890',
  source: 'instagram' as const,
  units: ['web-development' as const],
  need: 'Website perusahaan',
  nextActionOn: '2027-01-08',
  ...overrides,
});
const newClient = (overrides: Record<string, unknown> = {}) => ({
  name: 'PT Contoh Dua',
  kind: 'perusahaan' as const,
  firstSource: 'artikel' as const,
  ...overrides,
});
const newRenewal = (overrides: Record<string, unknown> = {}) => ({
  clientId: null as string | null,
  kind: 'domain' as const,
  name: 'contoh.test',
  expiresOn: '2027-06-01',
  payer: 'klien' as const,
  cost: 250_000,
  ...overrides,
});

describe.skipIf(!databaseUrl)('client and lead routes', () => {
  let actor: Actor;
  let superadmin: string;
  let ids: { client: string; lead: string; contact: string; record: string; renewal: string };

  async function done<T>(result: Promise<MutationResult<T>>): Promise<T> {
    const settled = await result;
    if (!settled.ok) throw new Error(JSON.stringify(settled));
    return settled.value;
  }
  const grantAccess = (clientId: string) =>
    done(
      saveAccessRecord(
        { clientId, serviceName: 'Hosting', holderName: 'Budi Contoh', grantedOn: '2026-01-05' },
        actor,
        op(),
      ),
    );

  beforeAll(() => {
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
    vi.stubEnv('DATABASE_URL', databaseUrl);
  });
  beforeEach(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    const admin = await signInWith('superadmin');
    superadmin = admin.token;
    session.token = superadmin;
    actor = { userId: admin.user.id, label: admin.user.email, correlationId: 'tes' };
    const created = await done(createQuickLead(quick(), actor, op()));
    const detail = (await getClient(created.clientId))!;
    ids = {
      client: created.clientId,
      lead: created.id,
      contact: detail.contacts[0]!.id,
      record: (await grantAccess(created.clientId)).id,
      renewal: (await done(saveRenewal(newRenewal({ clientId: created.clientId }), actor, op()))).id,
    };
  });
  afterAll(() => vi.unstubAllEnvs());

  type Grant = Partial<MenuPermissionFlags>;
  const ROLES: [string, Grant | 'superadmin' | null][] = [
    ['no session', null],
    ['no grant', {}],
    ['view', { view: true }],
    ['view+create', { view: true, create: true }],
    ['view+edit', { view: true, edit: true }],
    ['view+delete', { view: true, delete: true }],
    ['superadmin', 'superadmin'],
  ];
  const READ = ['view', 'view+create', 'view+edit', 'view+delete', 'superadmin'];
  const CREATE = ['view+create', 'superadmin'];
  const EDIT = ['view+edit', 'superadmin'];
  const DELETE = ['view+delete', 'superadmin'];

  // Valid requests only, so a role that is let through also gets its answer.
  const ENDPOINTS: [string, string[], RouteHandler, () => Call][] = [
    ['GET leads', READ, leadList.GET, () => ({})],
    ['GET leads/[id]', READ, lead.GET, () => ({ params: { id: ids.lead } })],
    ['GET leads/funnel', READ, funnel.GET, () => ({})],
    ['GET clients', READ, clientList.GET, () => ({})],
    ['GET clients/[id]', READ, client.GET, () => ({ params: { id: ids.client } })],
    ['GET renewals', READ, renewalList.GET, () => ({})],
    ['GET renewals/[id]', READ, renewal.GET, () => ({ params: { id: ids.renewal } })],
    ['POST renewals', CREATE, renewalList.POST, () => ({ body: { operationId: op(), input: newRenewal() } })],
    [
      'PATCH renewals/[id]',
      EDIT,
      renewal.PATCH,
      () => ({ params: { id: ids.renewal }, body: { operationId: op(), expectedRevision: 1, patch: newRenewal() } }),
    ],
    [
      'PATCH renewals/[id]/extend',
      EDIT,
      extend.PATCH,
      () => ({
        params: { id: ids.renewal },
        body: { operationId: op(), expectedRevision: 1, patch: { expiresOn: '2028-06-01' } },
      }),
    ],
    ['POST leads', CREATE, leadList.POST, () => ({ body: { operationId: op(), input: quick() } })],
    [
      'POST leads/[id]/activities',
      CREATE,
      activities.POST,
      () => ({
        params: { id: ids.lead },
        body: { operationId: op(), input: { happenedOn: today, channel: 'telepon', summary: 'Catatan' } },
      }),
    ],
    ['POST clients', CREATE, clientList.POST, () => ({ body: { operationId: op(), input: newClient() } })],
    ['POST clients/duplicates', CREATE, duplicates.POST, () => ({ body: { contact: '08123', name: '' } })],
    [
      'POST clients/[id]/contacts',
      CREATE,
      contactList.POST,
      () => ({ params: { id: ids.client }, body: { operationId: op(), input: { name: 'Sari Contoh' } } }),
    ],
    [
      'POST clients/[id]/access',
      CREATE,
      access.POST,
      () => ({
        params: { id: ids.client },
        body: { operationId: op(), input: { serviceName: 'Domain', holderName: 'Budi', grantedOn: today } },
      }),
    ],
    [
      'PATCH leads/[id]',
      EDIT,
      lead.PATCH,
      () => ({ params: { id: ids.lead }, body: { operationId: op(), expectedRevision: 1, patch: { title: 'Baru' } } }),
    ],
    [
      'PATCH clients/[id]',
      EDIT,
      client.PATCH,
      () => ({ params: { id: ids.client }, body: { operationId: op(), expectedRevision: 1, patch: newClient() } }),
    ],
    [
      'PATCH clients/[id]/contacts/[contactId]',
      EDIT,
      contact.PATCH,
      () => ({
        params: { id: ids.client, contactId: ids.contact },
        body: { operationId: op(), expectedRevision: 1, patch: { name: 'Sari Contoh' } },
      }),
    ],
    [
      'POST clients/[id]/access/[recordId]/revoke',
      EDIT,
      revoke.POST,
      () => ({
        params: { id: ids.client, recordId: ids.record },
        body: { operationId: op(), input: { revokedOn: today } },
      }),
    ],
    [
      'POST clients/[id]/anonymize',
      DELETE,
      anonymize.POST,
      () => ({ params: { id: ids.client }, body: { operationId: op() } }),
    ],
  ];

  it.each(ENDPOINTS)('%s is open to exactly: %s', async (name, allowed, handler, request) => {
    const statuses: Record<string, number> = {};
    const expected: Record<string, number> = {};
    for (const [role, grant] of ROLES) {
      if (grant === 'superadmin') session.token = superadmin;
      else session.token = grant ? (await signInWith({ clients: grant })).token : undefined;
      if (!allowed.includes(role)) expected[role] = grant ? 403 : 401;
      const { status } = await call(handler, request());
      statuses[role] = status;
      if (!allowed.includes(role)) continue;
      expected[role] = name.startsWith('POST') && !/duplicates|revoke|anonymize/.test(name) ? 201 : 200;
      // The next role changes the same record, so it must find it as it was.
      for (const table of ['clients', 'leads', 'client_contacts', 'renewals']) {
        await sql(`update ${table} set revision = 1`);
      }
      await sql(`update renewals set expires_on = '2027-06-01'`);
    }
    expect(statuses).toEqual(expected);
  });

  it('searching for duplicates needs view as well, because it answers with names', async () => {
    session.token = (await signInWith({ clients: { create: true } })).token;
    expect((await call(duplicates.POST, { body: { contact: '', name: '' } })).status).toBe(403);
  });

  it('stores a quick lead once, also when the answer got lost', async () => {
    const body = { operationId: op(), input: quick({ clientName: 'Toko Contoh', contact: 'toko@contoh.test' }) };
    const first = await call(leadList.POST, { body });
    const retry = await call(leadList.POST, { body });
    expect(retry.body).toMatchObject({ ok: true, replayed: true, value: { id: first.body.value.id } });
    const list = await call(leadList.GET, { search: 'toko@' });
    expect(list.body.value).toMatchObject({ items: [{ clientName: 'Toko Contoh' }], limitReached: false });
  });

  it('names the field of a refused input the way the form knows it', async () => {
    const input = quick({ contact: 'bukan kontak', need: '' });
    const { status, body } = await call(leadList.POST, { body: { operationId: op(), input } });
    expect(status).toBe(400);
    expect(Object.keys(body.issues).sort()).toEqual(['input.contact', 'input.need']);
  });

  it('answers a stale lead with 409, and the lead itself with the latest values', async () => {
    const change = (expectedRevision: number, title: string) =>
      call(lead.PATCH, {
        params: { id: ids.lead },
        body: { operationId: op(), expectedRevision, patch: { title } },
      });
    expect((await change(1, 'Pertama')).status).toBe(200);
    expect(await change(1, 'Kedua')).toMatchObject({ status: 409, body: { code: 'conflict', currentRevision: 2 } });
    const latest = await call(lead.GET, { params: { id: ids.lead } });
    expect(latest.body.value).toMatchObject({ title: 'Pertama', revision: 2, clientName: 'PT Contoh Satu' });
  });

  it('filters leads by source, unit and stage, and refuses a filter it does not know', async () => {
    const find = async (query: string) => (await call(leadList.GET, { query })).body;
    expect((await find('?source=instagram&unit=web-development&stage=baru')).value.items).toHaveLength(1);
    expect((await find('?source=artikel')).value.items).toHaveLength(0);
    expect((await find('?source=')).value.items).toHaveLength(1);
    for (const query of ['?source=tiktok', '?unit=x', '?stage=arsip', '?ownerId=7', '?sumber=artikel']) {
      expect((await find(query)).code, query).toBe('invalid_input');
    }
  });

  it('finds duplicates by a number typed in any way, and by name when there is no contact yet', async () => {
    const find = async (contactText: string, name = '') =>
      (await call(duplicates.POST, { body: { contact: contactText, name } })).body.value;
    const match = { clientId: ids.client, clientName: 'PT Contoh Satu' };
    expect(await find('+62 812 3456 7890')).toEqual([{ ...match, reason: 'whatsapp' }]);
    expect(await find('belum lengkap', 'contoh satu')).toEqual([{ ...match, reason: 'nama' }]);
    expect(await find('0899 9999 9999', 'Lain')).toEqual([]);
  });

  it('lists prospects without activity for 12 months, counted in Jakarta by the server', async () => {
    const yearAgo = `${shiftPeriod(periodOf(today), -12)}-01`;
    const quiet = await done(saveClient(newClient({ name: 'Diam Contoh' }), actor, op()));
    await sql(`update clients set last_activity_on = '${yearAgo}' where id = '${quiet.id}'`);
    const list = async (query: string) =>
      (await call(clientList.GET, { query })).body.value.items.map((item: { name: string }) => item.name);
    expect(await list('?inactive=12')).toEqual(['Diam Contoh']);
    expect(await list('')).toEqual(['Diam Contoh', 'PT Contoh Satu']);
    expect((await call(clientList.GET, { query: '?inactive=1' })).status).toBe(400);
  });

  it('counts the leads of the last three months unless other months are asked for', async () => {
    const lastMonth = shiftPeriod(periodOf(today), -2);
    await sql(`update leads set received_on = '${lastMonth}-01'`);
    const instagram = async (query: string) => {
      const { body } = await call(funnel.GET, { query });
      return body.value.rows.find((row: { source: string }) => row.source === 'instagram').masuk;
    };
    expect(await instagram('')).toBe(1);
    expect(await instagram(`?from=${periodOf(today)}&to=${periodOf(today)}`)).toBe(0);
    expect((await call(funnel.GET, { query: '?from=2026-13&to=2026-12' })).status).toBe(400);
  });

  it('changes a contact only under its own client', async () => {
    const other = await done(saveClient(newClient(), actor, op()));
    const change = (id: string) =>
      call(contact.PATCH, {
        params: { id, contactId: ids.contact },
        body: { operationId: op(), expectedRevision: 1, patch: { name: 'Sari', whatsappDigits: '+62 812-3456-7890' } },
      });
    expect((await change(other.id)).status).toBe(404);
    expect(await change(ids.client)).toMatchObject({ status: 200, body: { value: { whatsappDigits: '6281234567890' } } });
  });

  it('revokes an access record only under its own client', async () => {
    const other = await done(saveClient(newClient(), actor, op()));
    const send = (id: string, recordId = ids.record) =>
      call(revoke.POST, { params: { id, recordId }, body: { operationId: op(), input: { revokedOn: today } } });
    expect((await send(other.id)).status).toBe(404);
    expect((await send(ids.client, crypto.randomUUID())).status).toBe(404);
    expect((await getClient(ids.client))!.accessRecords[0]!.revokedOn).toBeNull();
    expect((await send(ids.client.toUpperCase(), ids.record.toUpperCase())).body.value.revokedOn).toBe(today);
  });

  it('lists renewals with their cost, for one client or before a date', async () => {
    await done(saveRenewal(newRenewal({ name: 'colony.test', expiresOn: '2027-01-08' }), actor, op()));
    const names = async (query: string) =>
      (await call(renewalList.GET, { query })).body.value.items.map((item: { name: string }) => item.name);
    expect(await names('')).toEqual(['colony.test', 'contoh.test']);
    expect(await names(`?clientId=${ids.client}`)).toEqual(['contoh.test']);
    expect(await names('?before=2027-02-01')).toEqual(['colony.test']);
    expect((await call(renewalList.GET, { query: '?before=besok' })).status).toBe(400);
    expect((await call(renewalList.GET, { search: 'contoh' })).status).toBe(400);
    session.token = (await signInWith({ clients: { view: true } })).token;
    const { body } = await call(renewal.GET, { params: { id: ids.renewal } });
    expect(body.value).toMatchObject({ clientName: 'PT Contoh Satu', cost: 250_000 });
  });

  it('extends a renewal to a later date only, and names the field when it is refused', async () => {
    const send = (expiresOn: string, expectedRevision = 1) =>
      call(extend.PATCH, {
        params: { id: ids.renewal },
        body: { operationId: op(), expectedRevision, patch: { expiresOn } },
      });
    expect(await send('2027-06-01')).toMatchObject({ status: 422, body: { code: 'not_later' } });
    expect(await send('nanti')).toMatchObject({ status: 400, body: { issues: { 'patch.expiresOn': expect.anything() } } });
    expect(await send('2028-06-01')).toMatchObject({ status: 200, body: { value: { expiresOn: '2028-06-01' } } });
    expect(await send('2029-06-01')).toMatchObject({ status: 409, body: { currentRevision: 2 } });
  });

  it('answers 404 for a record that does not exist', async () => {
    const params = { id: crypto.randomUUID() };
    expect((await call(lead.GET, { params })).status).toBe(404);
    expect((await call(client.GET, { params })).status).toBe(404);
    expect((await call(renewal.GET, { params })).status).toBe(404);
    expect((await call(anonymize.POST, { params, body: { operationId: op() } })).status).toBe(404);
  });

  it('anonymizes for good', async () => {
    const params = { id: ids.client };
    expect(await call(anonymize.POST, { params, body: { operationId: op() } })).toMatchObject({ status: 200 });
    expect((await getClient(ids.client))!.client.name).toBe('Klien terhapus');
    expect((await getLead(ids.lead))!.title).toBe('Prospek terhapus');
  });

  it('refuses to anonymize from the 12-month list once someone is active again', async () => {
    const params = { id: ids.client };
    const send = (inactive?: string) => call(anonymize.POST, { params, body: { operationId: op(), inactive } });
    expect(await send('12')).toMatchObject({ status: 422, body: { code: 'not_inactive' } });
    expect((await send('1')).status).toBe(400);
    expect((await getClient(ids.client))!.client.name).toBe('PT Contoh Satu');
    await sql(`update clients set last_activity_on = '${shiftDate(today, { months: -12 })}'`);
    expect((await send('12')).status).toBe(200);
  });

  it('does not count looking for duplicates as a change', async () => {
    const statuses = new Set<number>();
    for (let index = 0; index < 61; index += 1) {
      statuses.add((await call(duplicates.POST, { body: { contact: '', name: '' } })).status);
    }
    expect([...statuses]).toEqual([200]);
  });

  it('puts nothing anyone typed in the log or the audit, also when the server fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const secret = 'Rahasia Contoh';
      await call(leadList.POST, { body: { operationId: op(), input: quick({ clientName: secret, need: secret }) } });
      await call(leadList.GET, { search: secret });
      await sql('alter table clients rename to clients_gone');
      const broken = await call(leadList.POST, { body: { operationId: op(), input: quick({ clientName: secret }) } });
      const search = await call(leadList.GET, { search: secret });
      expect([broken.status, search.status]).toEqual([500, 500]);
      expect(logged).toHaveBeenCalledTimes(2);
      const audit = await getPostgresDb().select().from(businessAudit);
      expect(audit.length).toBeGreaterThan(0);
      for (const text of [JSON.stringify(logged.mock.calls), JSON.stringify(audit), JSON.stringify(broken.body)]) {
        expect(text).not.toContain('Rahasia');
        expect(text).not.toMatch(/8123456|instagram/);
      }
    } finally {
      logged.mockRestore();
    }
  });
});
