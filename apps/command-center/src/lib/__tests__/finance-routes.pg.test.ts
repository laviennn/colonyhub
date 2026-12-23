import crypto from 'node:crypto';
import { periodOf, shiftPeriod, todayJakarta } from '@colonyhub/content/business';
import {
  createProject,
  createQuickLead,
  issueInvoice,
  recordPayment,
  saveBusinessProfile,
  saveClient,
  saveExpense,
  saveInvoiceDraft,
  saveMilestone,
  saveRetainer,
  type Actor,
  type MutationResult,
} from '@colonyhub/db';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as categories from '@/app/api/business/expense-categories/route';
import * as expense from '@/app/api/business/expenses/[id]/route';
import * as replace from '@/app/api/business/expenses/[id]/replace/route';
import * as voidExpense from '@/app/api/business/expenses/[id]/void/route';
import * as expenses from '@/app/api/business/expenses/route';
import * as clientWork from '@/app/api/business/finance/clients/[id]/route';
import * as clientNames from '@/app/api/business/finance/clients/route';
import * as breakdown from '@/app/api/business/finance/breakdown/route';
import * as summary from '@/app/api/business/finance/summary/route';
import * as duplicate from '@/app/api/business/invoices/[id]/duplicate/route';
import * as issue from '@/app/api/business/invoices/[id]/issue/route';
import * as pay from '@/app/api/business/invoices/[id]/payments/route';
import * as invoice from '@/app/api/business/invoices/[id]/route';
import * as voidInvoice from '@/app/api/business/invoices/[id]/void/route';
import * as writeOff from '@/app/api/business/invoices/[id]/write-off/route';
import * as invoices from '@/app/api/business/invoices/route';
import * as fromMilestone from '@/app/api/business/milestones/[id]/invoice/route';
import * as voidPayment from '@/app/api/business/payments/[id]/void/route';
import * as renewals from '@/app/api/business/renewals/route';
import * as retainer from '@/app/api/business/retainers/[id]/route';
import * as retainerStatus from '@/app/api/business/retainers/[id]/status/route';
import * as retainers from '@/app/api/business/retainers/route';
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
const op = () => crypto.randomUUID();
const line = { kind: 'jasa', unit: 'creative', description: 'Website', quantity: 1, unitPrice: 1_000, discount: 0 } as const;

type Call = { id?: string; body?: Record<string, unknown>; query?: string };
async function call(handler: RouteHandler, { id, body, query = '' }: Call = {}) {
  const response = await handler(
    new Request(`${ORIGIN}/api/business/contoh${query}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify({ operationId: op(), ...body }),
    }),
    { params: Promise.resolve<Record<string, string>>(id === undefined ? {} : { id }) },
  );
  return { status: response.status, body: await response.json() };
}
async function done<T>(result: Promise<MutationResult<T>>): Promise<T> {
  const settled = await result;
  if (!settled.ok) throw new Error(JSON.stringify(settled));
  return settled.value;
}

describe.skipIf(!databaseUrl)('finance routes', () => {
  let actor: Actor;
  let superadmin: string;
  let clientId: string;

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
    const profile = {
      legalName: 'PT Contoh Koloni',
      address: 'Jl. Contoh 1',
      email: 'tagihan@contoh.test',
      phone: '021 555 0101',
      taxId: null,
      bankAccounts: [{ bank: 'Bank Contoh', number: '1234567890', holder: 'PT Contoh Koloni' }],
      documentFooter: { id: '', en: '' },
    };
    await done(saveBusinessProfile(profile, 0, actor, op(), { confirmBankChange: true }));
    clientId = (await done(saveClient({ name: 'PT Contoh Satu', kind: 'perusahaan', firstSource: 'artikel' }, actor, op()))).id;
  });
  afterAll(() => vi.unstubAllEnvs());

  const spent = { spentOn: today, categoryKey: 'tools', description: 'Langganan', amount: 100, fund: 'bisnis' as const };
  const paid = { receivedOn: today, cashAmount: 400, withheldAmount: 0, method: 'transfer' as const };
  const monthly = () => ({ clientId, name: 'Rawat', lines: [line], issueDay: 1 });
  const newDraft = () => done(saveInvoiceDraft({ clientId, lines: [line] }, actor, op()));
  const newIssued = async () => {
    const { id, revision } = await newDraft();
    return done(issueInvoice(id, { issueOn: today, dueOn: today }, revision, actor, op()));
  };
  const newExpense = () => done(saveExpense(spent, actor, op()));
  const newRetainer = () => done(saveRetainer(monthly(), actor, op()));

  const ROLES = {
    view: { view: true },
    'view+create': { view: true, create: true },
    'view+edit': { view: true, edit: true },
    'view+publish': { view: true, publish: true },
    'view+delete': { view: true, delete: true },
    'view+create+delete': { view: true, create: true, delete: true },
    // Every answer shows amounts, so without view nothing is open.
    'tanpa view': { create: true, edit: true, publish: true, delete: true },
  };
  const READ = Object.keys(ROLES).filter((role) => role !== 'tanpa view');
  const CREATE = ['view+create', 'view+create+delete'];
  const EDIT = ['view+edit'];
  const PUBLISH = ['view+publish'];
  const DELETE = ['view+delete', 'view+create+delete'];

  /** What is asked for is made again for every role, by the superadmin. */
  const ENDPOINTS: [name: string, allowed: string[], handler: RouteHandler, request: () => Promise<Call>, status?: number][] = [
    ['GET invoices', READ, invoices.GET, async () => ({})],
    ['GET invoices/[id]', READ, invoice.GET, async () => ({ id: (await newDraft()).id })],
    ['GET expenses', READ, expenses.GET, async () => ({})],
    ['GET expenses/[id]', READ, expense.GET, async () => ({ id: (await newExpense()).id })],
    ['GET expense-categories', READ, categories.GET, async () => ({})],
    ['GET retainers', READ, retainers.GET, async () => ({})],
    ['GET retainers/[id]', READ, retainer.GET, async () => ({ id: (await newRetainer()).id })],
    ['GET finance/summary', READ, summary.GET, async () => ({})],
    ['GET finance/breakdown', READ, breakdown.GET, async () => ({ query: `?period=${periodOf(today)}&by=unit` })],
    ['GET finance/clients', READ, clientNames.GET, async () => ({})],
    ['GET finance/clients/[id]', READ, clientWork.GET, async () => ({ id: clientId })],
    ['POST invoices', CREATE, invoices.POST, async () => ({ body: { input: { clientId, lines: [line] } } }), 201],
    [
      'POST invoices/[id]/duplicate',
      CREATE,
      duplicate.POST,
      async () => {
        const { id } = await newDraft();
        await call(voidInvoice.POST, { id, body: { expectedRevision: 1, reason: 'Salah' } });
        return { id, body: {} };
      },
      201,
    ],
    [
      'POST milestones/[id]/invoice',
      CREATE,
      fromMilestone.POST,
      async () => {
        const project = { clientId, name: 'Web', model: 'seed' as const, units: ['creative' as const], startOn: today };
        const { id: projectId } = await done(createProject(project, actor, op()));
        const step = { projectId, title: 'Awal', amount: 500 };
        return { id: (await done(saveMilestone(step, { canSeeMoney: true }, actor, op()))).id, body: {} };
      },
      201,
    ],
    ['POST expenses', CREATE, expenses.POST, async () => ({ body: { input: spent } }), 201],
    ['POST retainers', CREATE, retainers.POST, async () => ({ body: { input: monthly() } }), 201],
    [
      'PATCH invoices/[id]',
      EDIT,
      invoice.PATCH,
      async () => ({ id: (await newDraft()).id, body: { expectedRevision: 1, patch: { clientId, lines: [] } } }),
    ],
    [
      'PATCH expenses/[id]',
      EDIT,
      expense.PATCH,
      async () => ({ id: (await newExpense()).id, body: { expectedRevision: 1, patch: { ...spent, description: 'Lain' } } }),
    ],
    [
      'PATCH retainers/[id]',
      EDIT,
      retainer.PATCH,
      async () => ({ id: (await newRetainer()).id, body: { expectedRevision: 1, patch: monthly() } }),
    ],
    [
      'POST invoices/[id]/issue',
      PUBLISH,
      issue.POST,
      async () => ({ id: (await newDraft()).id, body: { expectedRevision: 1, patch: { issueOn: today, dueOn: today } } }),
    ],
    ['POST invoices/[id]/payments', PUBLISH, pay.POST, async () => ({ id: (await newIssued()).id, body: { input: paid } }), 201],
    [
      'POST retainers/[id]/status',
      PUBLISH,
      retainerStatus.POST,
      async () => ({ id: (await newRetainer()).id, body: { expectedRevision: 1, status: 'aktif' } }),
    ],
    [
      'POST invoices/[id]/void',
      DELETE,
      voidInvoice.POST,
      async () => ({ id: (await newIssued()).id, body: { expectedRevision: 2, reason: 'Salah' } }),
    ],
    [
      'POST invoices/[id]/write-off',
      DELETE,
      writeOff.POST,
      async () => ({
        id: (await newIssued()).id,
        body: { expectedRevision: 2, writeOff: { writtenOffOn: today, reason: 'Selisih' } },
      }),
    ],
    [
      'POST payments/[id]/void',
      DELETE,
      voidPayment.POST,
      async () => {
        const { id: invoiceId } = await newIssued();
        return { id: (await done(recordPayment({ ...paid, invoiceId }, actor, op()))).id, body: { reason: 'Salah' } };
      },
    ],
    [
      'POST expenses/[id]/void',
      DELETE,
      voidExpense.POST,
      async () => ({ id: (await newExpense()).id, body: { expectedRevision: 1, reason: 'Salah' } }),
    ],
    [
      'POST expenses/[id]/replace',
      ['view+create+delete'],
      replace.POST,
      async () => ({
        id: (await newExpense()).id,
        body: { expectedRevision: 1, patch: { ...spent, amount: 200, reason: 'Salah' } },
      }),
      201,
    ],
  ];

  it('opens every address to exactly the roles that may use it', async () => {
    const tokens: Record<string, string> = {};
    for (const [role, finance] of Object.entries(ROLES)) tokens[role] = (await signInWith({ finance })).token;
    const statuses: Record<string, Record<string, number>> = {};
    const expected: typeof statuses = {};
    for (const [name, allowed, handler, request, status = 200] of ENDPOINTS) {
      statuses[name] = {};
      expected[name] = { 'tanpa sesi': 401, superadmin: status };
      for (const [role, token] of [...Object.entries(tokens), ['tanpa sesi', undefined], ['superadmin', superadmin]] as const) {
        session.token = superadmin;
        const what = await request();
        session.token = token;
        statuses[name][role] = (await call(handler, what)).status;
        if (role in ROLES) expected[name][role] = allowed.includes(role) ? status : 403;
      }
    }
    expect(statuses).toEqual(expected);
  }, 60_000);

  it('names the leads of a client only to people who may see clients', async () => {
    const lead = { clientId, clientName: 'PT Contoh Satu', contact: '081200000001', need: 'Website baru' };
    await done(createQuickLead({ ...lead, source: 'artikel', units: ['creative'], nextActionOn: today }, actor, op()));
    const ask = async () => (await call(clientWork.GET, { id: clientId })).body.value;
    expect(await ask()).toMatchObject({ projects: [], leads: [{ title: 'Website baru' }] });
    session.token = (await signInWith({ finance: { view: true } })).token;
    expect(await ask()).toEqual({ projects: [], leads: [] });
  });

  it('answers with amounts as numbers, and refuses a month to come', async () => {
    const { id } = await newIssued();
    await call(pay.POST, { id, body: { input: paid } });
    const { value } = (await call(summary.GET)).body;
    expect(value).toMatchObject({ income: { current: 400 }, outstanding: { current: 600, invoices: 1 }, passthrough: null });
    expect(value.series).toHaveLength(12);
    expect(value.series.at(-1)).toEqual({ period: periodOf(today), income: 400, expense: 0, net: 400 });
    const next = shiftPeriod(periodOf(today), 1);
    expect(await call(summary.GET, { query: `?period=${next}` })).toMatchObject({ status: 422, body: { code: 'future_period' } });
    expect((await call(breakdown.GET, { query: `?period=${next}&by=unit` })).status).toBe(422);
    const listed = await call(invoices.GET, { query: `?paidIn=${periodOf(today)}&unit=creative` });
    expect(listed.body.value).toMatchObject({ limitReached: false, items: [{ id, counted: 400, remaining: 600 }] });
  });

  it('makes retainer drafts in the daily job, and shows the end among the renewals without amounts', async () => {
    const made = await done(saveRetainer({ ...monthly(), endsOn: '2099-12-31' }, actor, op()));
    await call(retainerStatus.POST, { id: made.id, body: { expectedRevision: 1, status: 'aktif' } });
    const job = DAILY_JOBS.find(({ name }) => name === 'retainer-drafts')!;
    expect(job.kind).toBe('business');
    expect(await job.run({ now: new Date(), stopAt: 0 })).toEqual({ created: 1, ended: 0 });
    expect(await job.run({ now: new Date(), stopAt: 0 })).toEqual({ created: 0, ended: 0 });
    session.token = (await signInWith({ clients: { view: true } })).token;
    const { body } = await call(renewals.GET);
    expect(body.value.contracts).toEqual([
      { retainerId: made.id, clientId, clientName: 'PT Contoh Satu', name: 'Rawat', expiresOn: '2099-12-31' },
    ]);
  });
});
