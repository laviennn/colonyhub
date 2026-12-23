import crypto from 'node:crypto';
import { z } from '@colonyhub/content/business';
import { BusinessStoreUnavailableError, businessAudit, getPostgresDb, type MutationResult } from '@colonyhub/db';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { businessRoute, refuse, type Access, type RouteHandler } from '@/lib/business-route';
import { signInWith, openLocalStore } from './accounts-fixture';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const ORIGIN = 'http://cc.test';
const schema = z.object({ name: z.string().min(1), lines: z.array(z.object({ amount: z.number() })) }).strict();
const VALID = { name: 'Contoh', lines: [{ amount: 1 }] };

function request(
  body?: unknown,
  { method = 'POST', origin = ORIGIN as string | null, url = `${ORIGIN}/api/business/contoh` } = {},
): Request {
  return new Request(url, {
    method,
    headers: { ...(origin ? { origin } : {}), 'content-type': 'application/json' },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const context = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });

beforeEach(() => {
  process.env.BUSINESS_SUITE_ENABLED = '1';
  delete process.env.DATABASE_URL;
  session.token = undefined;
});
afterAll(() => {
  delete process.env.BUSINESS_SUITE_ENABLED;
  delete process.env.DATABASE_URL;
});

describe('refusals, in order', () => {
  let cleanUp: () => void;
  beforeAll(() => {
    cleanUp = openLocalStore();
  });
  afterAll(() => cleanUp());

  const handler = vi.fn(async () => ({ ok: true as const, value: null }));
  const route = businessRoute({ menu: 'insights', action: 'edit', schema, maxBytes: 100, handler });
  const tooLarge = 'x'.repeat(101);

  async function answer(response: Response) {
    return { status: response.status, code: (await response.json()).code as string };
  }
  async function spendMutations(count: number): Promise<void> {
    for (let i = 0; i < count; i += 1) await route(request(''), context());
  }

  afterEach(() => {
    expect(handler).not.toHaveBeenCalled();
  });

  // Every request below also breaks all the rules that come after the one it is refused for.
  it('1. the suite is switched off: 404, whoever asks', async () => {
    for (const value of [undefined, '', '0', 'true']) {
      if (value === undefined) delete process.env.BUSINESS_SUITE_ENABLED;
      else process.env.BUSINESS_SUITE_ENABLED = value;
      const response = await route(request(tooLarge, { origin: 'https://lain.test' }), context());
      expect(await answer(response)).toEqual({ status: 404, code: 'not_found' });
    }
  });

  it('2. no session: 401', async () => {
    const response = await route(request(tooLarge, { origin: 'https://lain.test' }), context());
    expect(await answer(response)).toEqual({ status: 401, code: 'session_required' });
    session.token = 'bukan-sesi';
    expect((await route(request(VALID), context())).status).toBe(401);
  });

  it('3. a foreign origin: 403, for changes only', async () => {
    session.token = (await signInWith({}, { mustChangePassword: true })).token;
    for (const origin of ['https://lain.test', 'null', null]) {
      const response = await route(request(tooLarge, { origin }), context());
      expect(await answer(response)).toEqual({ status: 403, code: 'foreign_origin' });
    }
    const read = await route(request(undefined, { method: 'GET', origin: null }), context());
    expect((await answer(read)).code).toBe('forbidden');
  });

  it('4. no permission: 403', async () => {
    session.token = (await signInWith({ insights: { view: true } }, { mustChangePassword: true })).token;
    const response = await route(request(tooLarge), context());
    expect(await answer(response)).toEqual({ status: 403, code: 'forbidden' });
  });

  it('5. a temporary password: 403', async () => {
    session.token = (await signInWith({ insights: { edit: true } }, { mustChangePassword: true })).token;
    const response = await route(request(tooLarge), context());
    expect(await answer(response)).toEqual({ status: 403, code: 'password_change_required' });
  });

  it('6. more than 60 changes a minute: 429, per person and for changes only', async () => {
    vi.useFakeTimers({ now: Date.now() - (Date.now() % 60_000), toFake: ['Date'] });
    try {
      session.token = (await signInWith({ insights: { edit: true } })).token;
      await spendMutations(59);
      expect((await route(request(tooLarge), context())).status).toBe(413);
      const response = await route(request(tooLarge), context());
      expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(await answer(response)).toEqual({ status: 429, code: 'too_many_requests' });
      expect((await route(request(undefined, { method: 'GET' }), context())).status).toBe(400);

      session.token = (await signInWith({ insights: { edit: true } })).token;
      expect((await route(request(tooLarge), context())).status).toBe(413);
    } finally {
      vi.useRealTimers();
    }
  });

  it('7. a body over the limit: 413, also when its size is not announced', async () => {
    session.token = (await signInWith({ insights: { edit: true } })).token;
    expect(await answer(await route(request(tooLarge), context()))).toEqual({ status: 413, code: 'body_too_large' });

    const withoutSchema = businessRoute({ menu: 'insights', action: 'edit', maxBytes: 100, handler });
    for (const target of [route, withoutSchema]) {
      let sent = 0;
      const endless = new ReadableStream<Uint8Array>({
        pull(controller) {
          sent += 1;
          if (sent > 50) controller.error(new Error('The limit did not stop the reading.'));
          else controller.enqueue(new Uint8Array(60));
        },
      });
      const streamed = new Request(`${ORIGIN}/api/business/contoh`, {
        method: 'POST',
        headers: { origin: ORIGIN },
        body: endless,
        duplex: 'half',
      } as RequestInit);
      expect((await target(streamed, context())).status).toBe(413);
    }

    const usual = businessRoute({ menu: 'insights', action: 'edit', schema, handler });
    expect((await usual(request('x'.repeat(64 * 1024 + 1)), context())).status).toBe(413);
    expect((await usual(request('x'.repeat(64 * 1024)), context())).status).toBe(400);
  });

  it('8. a body that does not fit the schema: 400, with a message per field', async () => {
    session.token = (await signInWith({ insights: { edit: true } })).token;
    expect(await answer(await route(request('{'), context()))).toEqual({ status: 400, code: 'invalid_json' });

    const response = await route(request({ name: '', lines: [{ amount: 'satu' }], password: 'x' }), context());
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.code).toBe('invalid_input');
    expect(body.issues).toEqual({
      name: 'Required.',
      'lines.0.amount': 'This field is not valid.',
      password: 'This field is not known.',
    });
  });

  it('8. a message written in the schema wins over the general one', async () => {
    session.token = (await signInWith({ insights: { edit: true } })).token;
    const own = businessRoute({
      menu: 'insights',
      action: 'edit',
      schema: z.object({ name: z.string({ required_error: 'Isi nama klien.' }), total: z.number() }),
      handler,
    });
    expect((await (await own(request({}), context())).json()).issues).toEqual({
      name: 'Isi nama klien.',
      total: 'Required.',
    });
    expect((await (await own(request('[]'), context())).json()).issues).toEqual({ _: 'This field is not valid.' });
  });

  it('9. no database: 503', async () => {
    session.token = (await signInWith({ insights: { edit: true } })).token;
    const response = await route(request(VALID), context());
    expect(await answer(response)).toEqual({ status: 503, code: 'database_required' });
  });
});

describe('permissions', () => {
  let cleanUp: () => void;
  beforeAll(() => {
    cleanUp = openLocalStore();
  });
  afterAll(() => cleanUp());

  const handler = vi.fn(async () => ({ ok: true as const, value: null }));
  const get = () => request(undefined, { method: 'GET' });
  // Without a database, 503 means that every permission check was passed.
  const PASSED = 503;

  it('requires every permission listed in also', async () => {
    const route = businessRoute({
      menu: 'insights',
      action: 'view',
      also: [{ menu: 'tracking', action: 'edit' }],
      handler,
    });
    session.token = (await signInWith({ insights: { view: true }, tracking: { view: true } })).token;
    expect((await route(get(), context())).status).toBe(403);
    session.token = (await signInWith({ tracking: { edit: true } })).token;
    expect((await route(get(), context())).status).toBe(403);
    session.token = (await signInWith({ insights: { view: true }, tracking: { edit: true } })).token;
    expect((await route(get(), context())).status).toBe(PASSED);
    session.token = (await signInWith('superadmin')).token;
    expect((await route(get(), context())).status).toBe(PASSED);
  });

  it('lets authorize choose the permission from the record, and null means it does not exist', async () => {
    const authorize = vi.fn(async ({ params }: { params: Record<string, string> }): Promise<Access | null> =>
      params.kind === 'artikel'
        ? { menu: 'insights', action: 'publish' }
        : params.kind === 'pelacak'
          ? { menu: 'tracking', action: 'edit' }
          : null,
    );
    const route = businessRoute({ authorize, handler });
    session.token = (await signInWith({ insights: { publish: true } })).token;
    expect((await route(get(), context({ kind: 'artikel' }))).status).toBe(PASSED);
    expect((await route(get(), context({ kind: 'pelacak' }))).status).toBe(403);
    expect((await route(get(), context({ kind: 'lain' }))).status).toBe(404);

    authorize.mockClear();
    session.token = undefined;
    expect((await route(get(), context({ kind: 'artikel' }))).status).toBe(401);
    expect(authorize).not.toHaveBeenCalled();

    session.token = (await signInWith('superadmin')).token;
    const needsDatabase = businessRoute({
      authorize: async () => {
        throw new BusinessStoreUnavailableError();
      },
      handler,
    });
    expect((await needsDatabase(get(), context())).status).toBe(503);
  });
});

describe('allow, for records whose reader depends on the record', () => {
  let cleanUp: () => void;
  beforeAll(() => {
    cleanUp = openLocalStore();
  });
  afterAll(() => cleanUp());

  it('asks with the params and the user, and refuses anything but true', async () => {
    const handler = vi.fn(async () => ({ ok: true as const, value: null }));
    const allow = vi.fn(async (): Promise<boolean | null> => true);
    const route = businessRoute({ recordType: 'file', allow, handler });
    const get = () => route(request(undefined, { method: 'GET' }), context({ id }));
    const id = crypto.randomUUID();

    expect((await get()).status).toBe(401);
    expect(allow).not.toHaveBeenCalled();

    const { token, user } = await signInWith({});
    session.token = token;
    expect((await get()).status).toBe(503);
    expect(allow).toHaveBeenCalledWith({ params: { id }, user: expect.objectContaining({ id: user.id }) });
    allow.mockResolvedValue(false);
    expect((await get()).status).toBe(403);
    allow.mockResolvedValue(null);
    expect((await get()).status).toBe(404);

    // A superadmin gets no way around it.
    session.token = (await signInWith('superadmin')).token;
    allow.mockResolvedValue(false);
    expect((await get()).status).toBe(403);

    allow.mockResolvedValue(true);
    session.token = (await signInWith({}, { mustChangePassword: true })).token;
    expect((await get()).status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('ids in the address', () => {
  let cleanUp: () => void;
  beforeAll(() => {
    cleanUp = openLocalStore();
  });
  afterAll(() => cleanUp());

  const handler = vi.fn(async () => ({ ok: true as const, value: null }));
  const authorize = vi.fn(async (): Promise<Access> => ({ menu: 'insights', action: 'view' }));
  const get = () => request(undefined, { method: 'GET' });
  const id = crypto.randomUUID();

  it('answers 404 for anything but a uuid, after the session and before the record is looked up', async () => {
    const route = businessRoute({ authorize, handler });
    const bad: Record<string, string>[] = [
      { id: '7' },
      { id: '' },
      { id: `${id}x` },
      { id: "' OR 1=1" },
      { id, recordId: 'x' },
      { recordId: 'undefined' },
    ];
    for (const params of bad) expect((await route(get(), context(params))).status).toBe(401);
    session.token = (await signInWith({})).token;
    for (const params of bad) {
      const response = await route(get(), context(params));
      expect(response.status, JSON.stringify(params)).toBe(404);
      expect((await response.json()).code).toBe('not_found');
    }
    expect(authorize).not.toHaveBeenCalled();
    expect((await route(get(), context({ id, recordId: id.toUpperCase() }))).status).toBe(403);
  });

  it('leaves other params alone, and the ones a route lists as text', async () => {
    session.token = (await signInWith({ insights: { view: true } })).token;
    const PASSED = 503;
    const route = businessRoute({ authorize, handler });
    expect((await route(get(), context({ purpose: 'bukti', grid: 'x', idea: 'y' }))).status).toBe(PASSED);
    const withText = businessRoute({ authorize, handler, textParams: ['providerId'] });
    expect((await withText(get(), context({ id, providerId: 'abc' }))).status).toBe(PASSED);
    expect((await withText(get(), context({ id: 'abc', providerId: 'abc' }))).status).toBe(404);
  });
});

describe.skipIf(!databaseUrl)('with Postgres', () => {
  beforeEach(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    process.env.DATABASE_URL = databaseUrl;
  });

  const answerWith = (result: MutationResult<unknown>) =>
    businessRoute({ menu: 'insights', action: 'edit', handler: async () => result });

  it('hands the handler the parsed input, the params, the user and an actor for the audit', async () => {
    const signedIn = await signInWith({ insights: { edit: true } });
    session.token = signedIn.token;
    const id = crypto.randomUUID();
    const route = businessRoute({
      menu: 'insights',
      action: 'edit',
      schema: z.object({ name: z.string().trim() }),
      handler: async ({ input, params, user, actor, can }) => ({
        ok: true,
        value: {
          input,
          params,
          userId: user.id,
          actor,
          can: [can('insights', 'edit'), can('insights', 'publish')],
        },
      }),
    });
    const response = await route(request({ name: ' Contoh ', lain: 1 }), context({ id }));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const { ok, value } = await response.json();
    expect(ok).toBe(true);
    expect(value).toEqual({
      input: { name: 'Contoh' },
      params: { id },
      userId: signedIn.user.id,
      actor: { userId: signedIn.user.id, label: signedIn.user.email, correlationId: expect.any(String) },
      can: [true, false],
    });
  });

  it('reads the query for GET, and gives a handler without a schema the untouched body', async () => {
    session.token = (await signInWith({ insights: { view: true, edit: true } })).token;
    const list = businessRoute({
      menu: 'insights',
      action: 'view',
      schema: z.object({ stage: z.enum(['baru', 'menang']).optional() }),
      handler: async ({ input }) => ({ ok: true, value: input }),
    });
    const get = (query: string) =>
      list(request(undefined, { method: 'GET', url: `${ORIGIN}/api/business/contoh${query}` }), context());
    expect((await (await get('?stage=baru')).json()).value).toEqual({ stage: 'baru' });
    expect((await (await get('?stage=lain')).json()).issues).toHaveProperty('stage');

    const upload = businessRoute({
      menu: 'insights',
      action: 'edit',
      handler: async ({ request: received, input }) => {
        expect(input).toBeUndefined();
        return new Response(await received.arrayBuffer(), { headers: { 'content-type': 'image/png' } });
      },
    });
    const bytes = crypto.randomBytes(5_000);
    const response = await upload(
      new Request(`${ORIGIN}/api/business/contoh`, { method: 'POST', headers: { origin: ORIGIN }, body: bytes }),
      context(),
    );
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await response.arrayBuffer()).equals(bytes)).toBe(true);
  });

  it('takes the search text of a GET from a header, because addresses end up in access logs', async () => {
    session.token = (await signInWith({ insights: { view: true } })).token;
    const list = businessRoute({
      menu: 'insights',
      action: 'view',
      schema: z.object({ q: z.string().max(10).optional(), stage: z.string().optional() }).strict(),
      handler: async ({ input }) => ({ ok: true, value: input }),
    });
    const get = async (query: string, search?: string) => {
      const headers = search === undefined ? undefined : { 'x-search': search };
      return (await list(new Request(`${ORIGIN}/api/business/contoh${query}`, { headers }), context())).json();
    };
    expect((await get('?stage=baru', encodeURIComponent('Kopi é'))).value).toEqual({ stage: 'baru', q: 'Kopi é' });
    expect((await get('')).value).toEqual({});
    expect((await get('', 'x'.repeat(11))).issues).toHaveProperty('q');
    expect((await get('', '%E0%A4%A')).issues).toHaveProperty('q');
    expect((await get('?q=Kopi')).issues).toHaveProperty('q');
  });

  it('translates every mutation result to HTTP', async () => {
    session.token = (await signInWith({ insights: { edit: true } })).token;
    const send = async (route: ReturnType<typeof answerWith>) => {
      const response = await route(request(VALID), context());
      return { status: response.status, body: await response.json() };
    };
    expect(await send(answerWith({ ok: true, value: { id: 'a' }, replayed: true }))).toEqual({
      status: 200,
      body: { ok: true, value: { id: 'a' }, replayed: true },
    });
    const created = businessRoute({
      menu: 'insights',
      action: 'edit',
      handler: async () => ({ ok: true, value: { id: 'a' }, replayed: false, status: 201 }),
    });
    expect(await send(created)).toEqual({ status: 201, body: { ok: true, value: { id: 'a' }, replayed: false } });
    expect(await send(answerWith({ ok: false, reason: 'conflict', currentRevision: 4 }))).toMatchObject({
      status: 409,
      body: { ok: false, code: 'conflict', currentRevision: 4 },
    });
    expect(await send(answerWith({ ok: false, reason: 'not_found' }))).toMatchObject({
      status: 404,
      body: { ok: false, code: 'not_found' },
    });
    const invalid = { ok: false, reason: 'invalid', code: 'possible_duplicate', message: 'Sudah ada.' } as const;
    expect(await send(answerWith(invalid))).toEqual({
      status: 422,
      body: { ok: false, code: 'possible_duplicate', error: 'Sudah ada.' },
    });
    const issues = { 'lines.0.unit': 'Choose a unit.', validUntil: 'Isi tanggal.' };
    expect(await send(answerWith({ ...invalid, issues }))).toEqual({
      status: 422,
      body: { ok: false, code: 'possible_duplicate', error: 'Sudah ada.', issues },
    });
    const openItems = { deliverables: 2, milestones: 1 };
    expect(await send(answerWith({ ...invalid, code: 'open_items', openItems }))).toMatchObject({
      status: 422,
      body: { code: 'open_items', openItems },
    });
    const finance = businessRoute({
      menu: 'insights',
      action: 'edit',
      handler: async () => refuse(403, 'finance_required', 'Butuh izin Finance.'),
    });
    expect(await send(finance)).toEqual({
      status: 403,
      body: { ok: false, code: 'finance_required', error: 'Butuh izin Finance.' },
    });
  });

  describe('money', () => {
    const stored = { title: 'Published', amount: 7_654_321, member: { name: 'Rina', defaultRate: 7_654_321, rateUnit: 'jam' } };
    const visible = { title: 'Published', member: { name: 'Rina' } };
    const milestone = z.object({ title: z.string(), amount: z.number().nullable().optional() }).strict();
    const handler = vi.fn(async (): Promise<MutationResult<unknown>> => ({ ok: true, value: stored, replayed: false }));
    const options = { menu: 'insights', action: 'edit', schema: z.object({ input: milestone }).strict(), handler } as const;
    const ask = async (route: RouteHandler, input: object) => {
      const response = await route(request({ input }), context());
      return { status: response.status, body: await response.json() };
    };
    beforeEach(() => handler.mockClear());

    it('leaves every answer unless the user has finance:view, without the route doing anything', async () => {
      const route = businessRoute(options);
      session.token = (await signInWith({ insights: { edit: true }, finance: { edit: true } })).token;
      expect((await ask(route, { title: 'Published' })).body).toEqual({ ok: true, value: visible, replayed: false });
      handler.mockResolvedValueOnce({ ok: true, value: [stored], replayed: true });
      expect((await ask(route, { title: 'Published' })).body).toEqual({ ok: true, value: [visible], replayed: true });
      session.token = (await signInWith({ insights: { edit: true }, finance: { view: true } })).token;
      expect((await ask(route, { title: 'Published', amount: 1 })).body.value).toEqual(stored);
    });

    it('is refused in a request before the handler runs, also when it would clear an amount', async () => {
      const route = businessRoute(options);
      session.token = (await signInWith({ insights: { edit: true } })).token;
      for (const amount of [1, null]) {
        expect(await ask(route, { title: 'Published', amount })).toMatchObject({ status: 403, body: { ok: false, code: 'finance_required' } });
      }
      expect(handler).not.toHaveBeenCalled();
      // What the storage finds out later is the same refusal.
      handler.mockResolvedValueOnce({ ok: false, reason: 'invalid', code: 'finance_required', message: 'Butuh izin Finance.' });
      expect(await ask(route, { title: 'Published' })).toEqual({
        status: 403,
        body: { ok: false, code: 'finance_required', error: 'Butuh izin Finance.' },
      });
    });

    it('passes both ways where a route says that its amounts are open', async () => {
      const route = businessRoute({ ...options, openAmounts: true });
      session.token = (await signInWith({ insights: { edit: true } })).token;
      expect(await ask(route, { title: 'Published', amount: 1 })).toMatchObject({ status: 200, body: { value: stored } });
    });
  });

  it('records a missing permission in the audit, without the body', async () => {
    const { token, user } = await signInWith({ insights: { view: true } });
    session.token = token;
    const handler = vi.fn(async () => ({ ok: true as const, value: null }));
    const route = businessRoute({
      menu: 'insights',
      action: 'view',
      also: [
        { menu: 'tracking', action: 'edit' },
        { menu: 'settings', action: 'delete' },
      ],
      schema,
      textParams: ['id'],
      handler,
    });
    const id = crypto.randomUUID();
    expect((await route(request(VALID), context({ id }))).status).toBe(403);
    expect((await route(request(VALID), context({ id: 'bukan uuid, mungkin nama orang' }))).status).toBe(403);
    expect(handler).not.toHaveBeenCalled();

    const rows = (await getPostgresDb().select().from(businessAudit)).filter((row) => row.result === 'denied');
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.entityId).sort()).toEqual([id, null].sort());
    for (const row of rows) {
      expect(row).toMatchObject({
        actorId: user.id,
        actorLabel: user.email,
        action: 'access.denied',
        entityType: 'tracking',
        fields: ['tracking:edit', 'settings:delete'],
      });
      expect(row.correlationId).toMatch(/^[0-9a-f-]{36}$/);
    }
  });

  it('audits only the first five refusals of a person in a minute, and keeps refusing', async () => {
    const route = businessRoute({ menu: 'insights', action: 'view', handler: async () => ({ ok: true, value: null }) });
    const denied = async (userId: string) =>
      (await getPostgresDb().select().from(businessAudit)).filter(
        (row) => row.result === 'denied' && row.actorId === userId,
      ).length;
    const attempt = async () => (await route(request(undefined, { method: 'GET' }), context())).status;
    const people = [await signInWith({}), await signInWith({})];
    const minute = 60_000;
    vi.useFakeTimers({ now: Date.now() - (Date.now() % minute), toFake: ['Date'] });
    try {
      session.token = people[0]!.token;
      const statuses = await Promise.all(Array.from({ length: 12 }, attempt));
      expect(statuses).toEqual(Array(12).fill(403));
      expect(await denied(people[0]!.user.id)).toBe(5);

      session.token = people[1]!.token;
      expect(await attempt()).toBe(403);
      expect(await denied(people[1]!.user.id)).toBe(1);

      vi.setSystemTime(Date.now() + minute);
      session.token = people[0]!.token;
      expect(await attempt()).toBe(403);
      expect(await denied(people[0]!.user.id)).toBe(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it('answers an unexpected error with a correlation id, and keeps its text out of answer and log', async () => {
    session.token = (await signInWith({ insights: { edit: true } })).token;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const failures: Array<() => Promise<never>> = [
        async () => {
          throw new Error('rahasia: Budi 0812');
        },
        // Postgres repeats the value it could not read in its message.
        async () => {
          await getPostgresDb().execute("SELECT 'rahasia: Budi 0812'::uuid");
          throw new Error('unreachable');
        },
      ];
      for (const handler of failures) {
        logged.mockClear();
        const route = businessRoute({ menu: 'insights', action: 'edit', handler });
        const url = `${ORIGIN}/api/business/contoh?q=rahasia`;
        const response = await route(request(VALID, { url }), context());
        expect(response.status).toBe(500);
        const text = await response.text();
        expect(text).not.toMatch(/rahasia|Budi/);
        const { code, correlationId } = JSON.parse(text);
        expect(code).toBe('unexpected');
        expect(correlationId).toMatch(/^[0-9a-f-]{36}$/);
        const output = logged.mock.calls.flat().join('\n');
        expect(output).toContain(correlationId);
        expect(output).toContain('/api/business/contoh');
        expect(output).not.toMatch(/rahasia|Budi/);
      }
      expect(logged.mock.calls.flat().join('\n')).toContain('22P02');
    } finally {
      logged.mockRestore();
    }
  });
});
