import crypto from 'node:crypto';
import {
  buildProposalDraft,
  randomUuid,
  shiftDate,
  todayJakarta,
  type ProposalDraft,
} from '@colonyhub/content/business';
import {
  anonymizeClient,
  createQuickLead,
  createReviewLink,
  getPostgresDb,
  getReviewByToken,
  saveClient,
  saveContact,
  submitReviewDecisions,
  type Actor,
  type LeadRecord,
  type MenuPermissionFlags,
} from '@colonyhub/db';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cancel from '@/app/api/business/proposals/[id]/cancel/route';
import * as proposal from '@/app/api/business/proposals/[id]/route';
import * as names from '@/app/api/business/proposals/clients/route';
import * as scope from '@/app/api/business/proposals/scope/route';
import * as send from '@/app/api/business/proposals/[id]/send/route';
import * as list from '@/app/api/business/proposals/route';
import * as reissue from '@/app/api/business/review-links/[id]/reissue/route';
import * as revoke from '@/app/api/business/review-links/[id]/revoke/route';
import type { RouteHandler } from '@/lib/business-route';
import { DAILY_JOBS } from '@/lib/daily-jobs';
import { signInWith } from './accounts-fixture';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const ORIGIN = 'http://cc.test';
const today = todayJakarta();
const until = shiftDate(today, { days: 30 });

async function call(
  handler: RouteHandler,
  { id, body, query = '', search }: { id?: string; body?: Record<string, unknown>; query?: string; search?: string } = {},
) {
  const response = await handler(
    new Request(`${ORIGIN}/api/business/contoh${query}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...(search && { 'x-search': search }) },
      body: body === undefined ? undefined : JSON.stringify({ operationId: crypto.randomUUID(), ...body }),
    }),
    { params: Promise.resolve<Record<string, string>>(id === undefined ? {} : { id }) },
  );
  return { status: response.status, headers: response.headers, body: await response.json() };
}

const draft = (overrides: Partial<ProposalDraft> = {}): ProposalDraft => ({
  ...buildProposalDraft({ title: 'Website perusahaan', model: 'seed', units: ['creative'], locale: 'id' }),
  lines: [{ id: randomUuid(), unit: 'creative', kind: 'jasa', billing: 'sekali', description: 'Website', amount: 10_000_000 }],
  installments: [{ id: randomUuid(), label: 'Lunas', amount: 10_000_000, milestoneId: null, dueOn: null }],
  ...overrides,
});

describe.skipIf(!databaseUrl)('proposal and client link routes', () => {
  let actor: Actor;
  let superadmin: string;
  let lead: LeadRecord;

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
    const quick = {
      clientName: 'PT Contoh Satu',
      contact: '0812-3456-7890',
      source: 'instagram' as const,
      units: [],
      need: 'Website',
      nextActionOn: '2027-01-08',
    };
    const made = await createQuickLead(quick, actor, crypto.randomUUID());
    if (!made.ok) throw new Error(made.reason);
    lead = made.value;
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => vi.unstubAllEnvs());

  const input = (overrides: Record<string, unknown> = {}) => ({
    clientId: lead.clientId,
    leadId: lead.id,
    draft: draft(),
    validUntil: until,
    ...overrides,
  });
  const make = async (overrides: Record<string, unknown> = {}) =>
    (await call(list.POST, { body: { input: input(overrides) } })).body.value as { id: string; revision: number };
  const makeSent = async () => {
    const { id } = await make();
    const { body } = await call(send.POST, { id, body: { expectedRevision: 1 } });
    return { id, linkId: body.value.linkId as string, rawToken: body.value.rawToken as string };
  };
  const addReportLink = () =>
    getPostgresDb().transaction((tx) =>
      createReviewLink(tx, {
        kind: 'report',
        targetId: crypto.randomUUID(),
        clientId: lead.clientId,
        locale: 'id',
        snapshot: {},
        expiresAt: new Date(Date.now() + 86_400_000),
        actor,
      }),
    );
  const as = async (grants: Record<string, Partial<MenuPermissionFlags>>) => {
    session.token = (await signInWith(grants)).token;
  };

  it('takes a proposal from draft to sent and changed again', async () => {
    const created = await call(list.POST, { body: { input: input() } });
    expect(created).toMatchObject({ status: 201, body: { value: { status: 'draft', number: null, revision: 1 } } });
    const { id } = created.body.value;
    const sent = await call(send.POST, { id, body: { expectedRevision: 1 } });
    expect(sent).toMatchObject({ status: 200, body: { replayed: false, value: { proposal: { status: 'terkirim', currentVersion: 1 } } } });
    expect(sent.headers.get('cache-control')).toBe('private, no-store');
    const { rawToken, linkId } = sent.body.value;
    expect(await getReviewByToken(rawToken)).toMatchObject({ state: 'aktif', link: { id: linkId } });

    const detail = await call(proposal.GET, { id });
    expect(detail).toMatchObject({ status: 200, body: { value: { links: [{ id: linkId, state: 'aktif' }] } } });
    expect(JSON.stringify(detail.body)).not.toContain(rawToken);

    const patch = input({ draft: draft({ title: 'Website baru' }) });
    expect(await call(proposal.PATCH, { id, body: { expectedRevision: 2, patch } })).toMatchObject({
      status: 200,
      body: { value: { status: 'draft', title: 'Website baru', revision: 3 } },
    });
    expect((await getReviewByToken(rawToken))!.state).toBe('dicabut');
    expect(await call(proposal.PATCH, { id, body: { expectedRevision: 2, patch } })).toMatchObject({
      status: 409,
      body: { code: 'conflict', currentRevision: 3 },
    });
    expect((await call(cancel.POST, { id, body: { expectedRevision: 3 } })).body.value.status).toBe('dibatalkan');
  });

  it('gives the token once, also when the same request comes again', async () => {
    const { id } = await make();
    const body = { operationId: crypto.randomUUID(), expectedRevision: 1 };
    const { linkId } = (await call(send.POST, { id, body })).body.value;
    expect((await call(send.POST, { id, body })).body).toMatchObject({ replayed: true, value: { linkId, rawToken: null } });
  });

  it('answers with everything that is missing, each at its own field', async () => {
    const { id } = await make({ draft: draft({ scope: [], installments: [] }), validUntil: null });
    const answer = await call(send.POST, { id, body: { expectedRevision: 1 } });
    expect(answer).toMatchObject({ status: 422, body: { ok: false, code: 'proposal_incomplete' } });
    expect(Object.keys(answer.body.issues)).toEqual(['scope', 'installments', 'validUntil']);
  });

  it('refuses a draft with unknown or broken fields, and takes a very long one', async () => {
    const wrong = await call(list.POST, { body: { input: input({ draft: { ...draft(), title: '', price: 1 }, number: 'PRO-1' }) } });
    expect(wrong.status).toBe(400);
    expect(Object.keys(wrong.body.issues).sort()).toEqual(['input.draft.price', 'input.draft.title', 'input.number']);
    const scope = Array.from({ length: 100 }, () => ({ id: randomUuid(), unit: 'creative' as const, text: 'é'.repeat(500) }));
    expect((await call(list.POST, { body: { input: input({ draft: draft({ scope }) }) } })).status).toBe(201);
  });

  it('lists without drafts and filters', async () => {
    const { id } = await makeSent();
    await make({ draft: draft({ title: 'Kampanye' }) });
    const all = await call(list.GET);
    expect(all.body.value.items).toHaveLength(2);
    expect(JSON.stringify(all.body)).not.toMatch(/draftJson|"scope"|"lines"/);
    const found = async (options: { query?: string; search?: string }) =>
      (await call(list.GET, options)).body.value.items.map((item: { id: string }) => item.id);
    expect(await found({ query: '?status=terkirim' })).toEqual([id]);
    expect(await found({ query: `?clientId=${crypto.randomUUID()}` })).toEqual([]);
    expect(await found({ search: 'perusahaan' })).toEqual([id]);
    expect((await call(list.GET, { query: '?status=hilang' })).status).toBe(400);
  });

  it('revokes a link and makes a new one', async () => {
    const { id, linkId, rawToken } = await makeSent();
    expect(await call(revoke.POST, { id: linkId, body: {} })).toMatchObject({ status: 200, body: { value: { linkId } } });
    expect((await getReviewByToken(rawToken))!.state).toBe('dicabut');
    const again = await call(reissue.POST, { id: linkId, body: {} });
    expect(again).toMatchObject({ status: 200, body: { value: { linkId } } });
    expect(await getReviewByToken(rawToken)).toBeNull();
    const name = 'Budi Contoh';
    const decisions = [{ itemRef: 'utama', decision: 'setuju' as const, note: null, payload: null }];
    expect((await submitReviewDecisions({ rawToken: again.body.value.rawToken, name, decisions })).ok).toBe(true);
    for (const route of [revoke, reissue]) {
      expect(await call(route.POST, { id: linkId, body: {} })).toMatchObject({ status: 422, body: { code: 'link_decided' } });
    }
    expect((await call(revoke.POST, { id: linkId, body: { confirmDecided: false } })).status).toBe(400);
    expect(await call(revoke.POST, { id: linkId, body: { confirmDecided: true } })).toMatchObject({ status: 200, body: { value: { linkId } } });
    const detail = (await call(proposal.GET, { id })).body.value;
    expect(detail).toMatchObject({ proposal: { status: 'disetujui' }, links: [{ state: 'dicabut', decisions: [{ decidedByName: name }] }] });
    for (const route of [revoke, reissue]) {
      expect((await call(route.POST, { id: crypto.randomUUID(), body: {} })).status).toBe(404);
      expect((await call(route.POST, { id: 'x', body: {} })).status).toBe(404);
    }
  });

  it('finds clients by name for a new proposal, with nothing but the id and the name', async () => {
    const client = await saveClient({ name: 'CV Contoh Dua', kind: 'perusahaan', firstSource: 'artikel' }, actor, crypto.randomUUID());
    if (!client.ok) throw new Error(client.reason);
    // No access to clients at all: that is whom this route is for.
    await as({ proposals: { view: true, create: true } });
    const all = await call(names.GET);
    expect(all).toMatchObject({ status: 200 });
    expect(all.body.value).toEqual({
      items: [
        { id: client.value.id, name: 'CV Contoh Dua' },
        { id: lead.clientId, name: 'PT Contoh Satu' },
      ],
      limitReached: false,
    });
    const found = async (q: string) =>
      (await call(names.GET, { search: encodeURIComponent(q) })).body.value.items.map((item: { name: string }) => item.name);
    expect(await found('dua')).toEqual(['CV Contoh Dua']);
    for (const q of ['0812', '6281234567890', 'perusahaan', '%']) expect(await found(q), q).toEqual([]);
    expect((await call(names.GET, { query: '?q=contoh' })).status).toBe(400);

    session.token = superadmin;
    await anonymizeClient(client.value.id, actor, crypto.randomUUID());
    expect(await found('')).toEqual(['PT Contoh Satu']);
  });

  it('gives the published scope of the chosen units, in the language of the proposal', async () => {
    await as({ proposals: { view: true } });
    const read = async (query: string) => (await call(scope.GET, { query })).body.value;
    for (const locale of ['id', 'en'] as const) {
      const built = buildProposalDraft({ title: 'x', model: 'seed', units: ['creative', 'web-development'], locale });
      expect(await read(`?units=web-development,creative&locale=${locale}`)).toEqual({
        scope: built.scope.map(({ unit, text }) => ({ unit, text })),
        exclusions: built.exclusions.map(({ text }) => text),
      });
    }
    expect(await read('?locale=id')).toEqual({ scope: [], exclusions: [] });
    for (const query of ['?units=creative', '?units=lain&locale=id', '?units=creative&locale=fr']) {
      expect((await call(scope.GET, { query })).status, query).toBe(400);
    }
  });

  describe('permissions', () => {
    const every = { view: true, create: true, edit: true, publish: true, delete: true };

    it('asks for its own action of proposals on every route', async () => {
      const { id } = await make();
      const sent = await makeSent();
      const change = { expectedRevision: 1, patch: input() };
      const calls = {
        view: [() => call(list.GET), () => call(proposal.GET, { id }), () => call(scope.GET, { query: '?locale=id' })],
        create: [() => call(list.POST, { body: { input: input() } }), () => call(names.GET)],
        edit: [() => call(proposal.PATCH, { id, body: change })],
        publish: [
          () => call(send.POST, { id, body: { expectedRevision: 1 } }),
          () => call(revoke.POST, { id: sent.linkId, body: {} }),
          () => call(reissue.POST, { id: sent.linkId, body: {} }),
        ],
        delete: [() => call(cancel.POST, { id, body: { expectedRevision: 1 } })],
      };
      for (const [action, routes] of Object.entries(calls)) {
        // Everything except this one action, so a role that may edit cannot send.
        await as({ proposals: { ...every, [action]: false }, clients: { view: true, create: true, edit: true, delete: true } });
        for (const route of routes) expect((await route()).status, action).toBe(403);
      }
      session.token = superadmin;
      expect((await call(proposal.GET, { id })).body.value.proposal).toMatchObject({ status: 'draft', revision: 1 });
      expect((await getReviewByToken(sent.rawToken))!.state).toBe('aktif');
    });

    it('gives a role that may only view proposals no way to a contact or to private data of the client', async () => {
      const sent = await makeSent();
      const secrets = ['sari', 'rahasia', '81398765432', '81234567890', 'jalan', '01.234'];
      const contact = await saveContact(
        { clientId: lead.clientId, name: 'Sari Rahasia', email: 'sari@rahasia.test', whatsappDigits: '6281398765432' },
        actor,
        crypto.randomUUID(),
      );
      const client = await saveClient(
        {
          id: lead.clientId,
          expectedRevision: 1,
          name: 'PT Contoh Satu',
          kind: 'perusahaan',
          firstSource: 'instagram',
          billingAddress: 'Jalan Rahasia 1',
          taxId: '01.234.567.8',
          website: 'https://rahasia.test',
          notes: 'Rahasia',
        },
        actor,
        crypto.randomUUID(),
      );
      expect([contact.ok, client.ok]).toEqual([true, true]);

      await as({ proposals: { view: true } });
      const search = async (q: string) => (await call(list.GET, { search: encodeURIComponent(q) })).body.value.items;
      expect(await search('contoh satu')).toHaveLength(1);
      for (const q of ['Sari', 'sari@rahasia.test', 'rahasia', '6281398765432', '62812', '0812-3456', 'Jalan', '01.234']) {
        expect(await search(q), q).toEqual([]);
      }
      const answers = [await call(list.GET), await call(proposal.GET, { id: sent.id })];
      for (const { status, body } of answers) {
        expect(status).toBe(200);
        const text = JSON.stringify(body).toLowerCase();
        for (const secret of secrets) expect(text, secret).not.toContain(secret);
      }
    });

    it('shows and takes amounts without finance:view, because whoever writes a proposal needs them', async () => {
      await as({ proposals: every });
      const amount = 7_654_321;
      const priced = draft({
        lines: [{ ...draft().lines[0]!, amount }],
        installments: [{ ...draft().installments[0]!, amount }],
      });
      const made = await call(list.POST, { body: { input: input({ draft: priced }) } });
      expect(made.status).toBe(201);
      const { id } = made.body.value;
      const change = { expectedRevision: 1, patch: input({ draft: priced }) };
      const answers = [
        made.body.value.draftJson,
        (await call(proposal.PATCH, { id, body: change })).body.value.draftJson,
        (await call(proposal.GET, { id })).body.value.proposal.draftJson,
        (await call(send.POST, { id, body: { expectedRevision: 2 } })).body.value.proposal.draftJson,
        (await call(cancel.POST, { id: (await make()).id, body: { expectedRevision: 1 } })).body.value.draftJson,
      ];
      expect(answers.map(({ lines }) => lines[0].amount)).toEqual([amount, amount, amount, amount, 10_000_000]);
    });

    it('lets a role that may only publish proposals handle a proposal link, not a report link', async () => {
      const sent = await makeSent();
      const report = await addReportLink();
      await as({ proposals: { view: true, publish: true } });
      for (const route of [reissue, revoke]) {
        expect((await call(route.POST, { id: report.linkId, body: {} })).status).toBe(403);
        expect((await call(route.POST, { id: sent.linkId, body: {} })).status).toBe(200);
      }
      expect((await getReviewByToken(report.rawToken))!.state).toBe('aktif');

      await as({ reports: { view: true, publish: true } });
      expect((await call(reissue.POST, { id: sent.linkId, body: {} })).status).toBe(403);
      // Allowed, but reports have no page before phase 7.
      expect(await call(reissue.POST, { id: report.linkId, body: {} })).toMatchObject({
        status: 422,
        body: { code: 'review_kind_unsupported' },
      });
      expect((await call(revoke.POST, { id: report.linkId, body: {} })).status).toBe(200);
      expect((await getReviewByToken(report.rawToken))!.state).toBe('dicabut');
    });
  });

  it('expires proposals in the daily job, once', async () => {
    const { id } = await makeSent();
    const job = DAILY_JOBS.find(({ name }) => name === 'expire-proposals')!;
    expect(job.kind).toBe('business');
    const run = (date: string) => job.run({ now: new Date(`${date}T01:00:00+07:00`), stopAt: 0 });
    expect(await run(until)).toEqual({ expired: 0 });
    const dayAfter = shiftDate(until, { days: 1 });
    expect(await Promise.all([run(dayAfter), run(dayAfter)])).toEqual(
      expect.arrayContaining([{ expired: 1 }, { expired: 0 }]),
    );
    expect((await call(proposal.GET, { id })).body.value.proposal.status).toBe('kedaluwarsa');
  });
});
