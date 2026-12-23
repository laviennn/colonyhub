import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  anonymizeClient,
  businessAudit,
  clientProjects,
  getPostgresDb,
  projectDeliverables,
  projectMilestones,
  saveClient,
  saveContact,
  teamMembers,
  type Actor,
  type MenuPermissionFlags,
} from '@colonyhub/db';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as requestReview from '@/app/api/business/deliverables/[id]/request-review/route';
import * as cancel from '@/app/api/business/projects/[id]/cancel/route';
import * as close from '@/app/api/business/projects/[id]/close/route';
import * as cycle from '@/app/api/business/projects/[id]/cycles/[cycleId]/route';
import * as cycles from '@/app/api/business/projects/[id]/cycles/route';
import * as removeDeliverable from '@/app/api/business/projects/[id]/deliverables/[deliverableId]/remove/route';
import * as deliverable from '@/app/api/business/projects/[id]/deliverables/[deliverableId]/route';
import * as deliverables from '@/app/api/business/projects/[id]/deliverables/route';
import * as removeLink from '@/app/api/business/projects/[id]/links/[linkId]/remove/route';
import * as link from '@/app/api/business/projects/[id]/links/[linkId]/route';
import * as links from '@/app/api/business/projects/[id]/links/route';
import * as completeMilestone from '@/app/api/business/projects/[id]/milestones/[milestoneId]/complete/route';
import * as removeMilestone from '@/app/api/business/projects/[id]/milestones/[milestoneId]/remove/route';
import * as reopenMilestone from '@/app/api/business/projects/[id]/milestones/[milestoneId]/reopen/route';
import * as milestone from '@/app/api/business/projects/[id]/milestones/[milestoneId]/route';
import * as milestones from '@/app/api/business/projects/[id]/milestones/route';
import * as reopen from '@/app/api/business/projects/[id]/reopen/route';
import * as removePoint from '@/app/api/business/projects/[id]/review-points/[pointId]/remove/route';
import * as point from '@/app/api/business/projects/[id]/review-points/[pointId]/route';
import * as points from '@/app/api/business/projects/[id]/review-points/route';
import * as project from '@/app/api/business/projects/[id]/route';
import * as assignees from '@/app/api/business/projects/assignees/route';
import * as clientNames from '@/app/api/business/projects/clients/route';
import * as board from '@/app/api/business/projects/route';
import type { RouteHandler } from '@/lib/business-route';
import { signInWith } from './accounts-fixture';
import { callRoute, type Call, type Reply } from './api-call';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const AMOUNT = 7_654_321;
const op = () => crypto.randomUUID();
const every = { view: true, create: true, edit: true, publish: true, delete: true };

describe.skipIf(!databaseUrl)('project routes', () => {
  let actor: Actor;
  let clientId: string;
  let memberId: string;
  /** Every handler that was asked, to find a route that a test about all of them has forgotten. */
  let asked: Set<RouteHandler>;

  beforeAll(() => {
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
    vi.stubEnv('DATABASE_URL', databaseUrl);
  });
  beforeEach(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    asked = new Set();
    const admin = await signInWith('superadmin');
    session.token = admin.token;
    actor = { userId: admin.user.id, label: admin.user.email, correlationId: 'tes' };
    const client = await saveClient({ name: 'PT Contoh Satu', kind: 'perusahaan', firstSource: 'instagram' }, actor, op());
    if (!client.ok) throw new Error(client.reason);
    clientId = client.value.id;
    const [member] = await db()
      .insert(teamMembers)
      .values({ name: 'Rina Contoh', kind: 'freelancer', defaultRate: AMOUNT, rateUnit: 'jam', email: 'rina@contoh.test' })
      .returning();
    memberId = member!.id;
  });
  afterAll(() => vi.unstubAllEnvs());

  const db = () => getPostgresDb();
  const call = (handler: RouteHandler, options?: Call) => {
    asked.add(handler);
    return callRoute(handler, options);
  };
  const as = async (grants: Record<string, Partial<MenuPermissionFlags>>) => {
    session.token = (await signInWith(grants)).token;
  };
  const ok = ({ status, body, text }: Reply) => {
    if (status >= 300) throw new Error(`${status} ${text}`);
    return body.value;
  };

  const input = (more: object = {}) => ({
    clientId,
    name: 'Website baru',
    model: 'grow',
    units: ['creative'],
    startOn: '2027-01-08',
    leadMemberId: memberId,
    ...more,
  });
  const make = async (more: object = {}) => ok(await call(board.POST, { body: { input: input(more) } })) as { id: string; revision: number };

  const KINDS = {
    deliverable: { list: deliverables, one: deliverable, remove: removeDeliverable, param: 'deliverableId', input: { unit: 'creative', title: 'Logo' }, listed: 'deliverables' },
    milestone: { list: milestones, one: milestone, remove: removeMilestone, param: 'milestoneId', input: { title: 'Published' }, listed: 'milestones' },
    'review point': { list: points, one: point, remove: removePoint, param: 'pointId', input: { title: 'Tinjau desain', plannedOn: '2027-01-20' }, listed: 'reviewPoints' },
    link: { list: links, one: link, remove: removeLink, param: 'linkId', input: { label: 'Figma', url: 'https://contoh.test/a' }, listed: 'links' },
    cycle: { list: cycles, one: cycle, remove: null, param: 'cycleId', input: { period: '2027-02', focus: 'Ads' }, listed: 'cycles' },
  } as const;
  type Kind = keyof typeof KINDS;
  const kinds = Object.keys(KINDS) as Kind[];
  const add = (kind: Kind, id: string, more: object = {}) =>
    call(KINDS[kind].list.POST, { params: { id }, body: { input: { ...KINDS[kind].input, ...more } } });
  const change = (kind: Kind, id: string, itemId: string, expectedRevision: number, more: object = {}) =>
    call(KINDS[kind].one.PATCH, {
      params: { id, [KINDS[kind].param]: itemId },
      body: { expectedRevision, patch: { ...KINDS[kind].input, ...more } },
    });
  const milestoneCall = (route: { POST: RouteHandler }, id: string, milestoneId: string, expectedRevision: number, more: object = {}) =>
    call(route.POST, { params: { id, milestoneId }, body: { expectedRevision, ...more } });

  it('takes a project from start to finish, with a pause, and opens it again', async () => {
    const made = await call(board.POST, { body: { input: input({ model: 'seed' }) } });
    expect(made).toMatchObject({ status: 201, body: { ok: true, value: { stage: 'discover', status: 'berjalan', revision: 1 } } });
    const { id } = made.body.value;
    const patch = (expectedRevision: number, values: object) =>
      call(project.PATCH, { params: { id }, body: { expectedRevision, patch: values } });
    expect(await patch(1, { stage: 'create' })).toMatchObject({ status: 200, body: { value: { stage: 'create' } } });
    expect(await patch(1, { stage: 'define' })).toMatchObject({ status: 409, body: { code: 'conflict', currentRevision: 2 } });
    expect(await patch(2, { status: 'jeda' })).toMatchObject({ status: 200, body: { value: { status: 'jeda' } } });
    expect(await patch(3, { status: 'berjalan' })).toMatchObject({ status: 200, body: { value: { status: 'berjalan' } } });
    // Ending a project has a route and a permission of its own.
    for (const status of ['selesai', 'batal']) expect((await patch(4, { status })).status).toBe(400);
    ok(await add('deliverable', id));
    ok(await add('milestone', id));

    const end = (route: { POST: RouteHandler }, expectedRevision: number, more: object = {}) =>
      call(route.POST, { params: { id }, body: { expectedRevision, ...more } });
    const openItems = { deliverables: 1, milestones: 1 };
    expect(await end(close, 4)).toMatchObject({ status: 422, body: { code: 'open_items', openItems } });
    expect(await end(close, 4, { confirmOpenItems: { deliverables: 0, milestones: 1 } })).toMatchObject({ status: 422, body: { openItems } });
    expect(await end(close, 4, { confirmOpenItems: openItems })).toMatchObject({ status: 200, body: { value: { status: 'selesai' } } });
    expect(await patch(5, { stage: 'improve' })).toMatchObject({ status: 422, body: { code: 'project_closed' } });
    expect(await end(reopen, 5)).toMatchObject({ status: 200, body: { value: { status: 'berjalan', closedOn: null } } });

    expect(await end(cancel, 6)).toMatchObject({ status: 400, body: { issues: { reason: expect.any(String) } } });
    expect(await end(cancel, 6, { reason: 'Client berhenti' })).toMatchObject({ status: 422, body: { code: 'open_items', openItems } });
    expect(await end(cancel, 6, { reason: 'Client berhenti', confirmOpenItems: openItems })).toMatchObject({
      status: 200,
      body: { value: { status: 'batal', cancelReason: 'Client berhenti' } },
    });
    expect(await end(reopen, 7)).toMatchObject({ status: 422, body: { code: 'project_cancelled' } });
  });

  it.each(kinds)('adds, changes and removes a %s', async (kind) => {
    const { id } = await make();
    const { id: other } = await make({ name: 'Lain' });
    const { listed, param, remove } = KINDS[kind];
    const itemsNow = async () => (ok(await call(project.GET, { params: { id } }))[listed].items as { id: string }[]).map((item) => item.id);
    const added = await add(kind, id);
    expect(added).toMatchObject({ status: 201, body: { value: { projectId: id, revision: 1 } } });
    const itemId = added.body.value.id;
    expect(await itemsNow()).toContain(itemId);
    expect((await change(kind, other, itemId, 1)).status).toBe(404);
    expect(await change(kind, id, itemId, 1)).toMatchObject({ status: 200, body: { value: { id: itemId, revision: 2 } } });
    expect(await change(kind, id, itemId, 1)).toMatchObject({ status: 409, body: { currentRevision: 2 } });
    expect((await change(kind, id, itemId, 2, { projectId: other })).status).toBe(400);
    if (!remove) return;
    const removal = { params: { id, [param]: itemId }, body: { operationId: op(), expectedRevision: 2 } };
    expect((await call(remove.POST, { ...removal, params: { id: other, [param]: itemId }, body: { expectedRevision: 2 } })).status).toBe(404);
    expect(await call(remove.POST, removal)).toMatchObject({ status: 200, body: { value: { id: itemId }, replayed: false } });
    expect(await call(remove.POST, removal)).toMatchObject({ status: 200, body: { value: { id: itemId }, replayed: true } });
    expect(await itemsNow()).not.toContain(itemId);
  });

  it('finishes a milestone and takes that back', async () => {
    const { id } = await make();
    const { id: milestoneId } = ok(await add('milestone', id));
    expect(await milestoneCall(completeMilestone, id, milestoneId, 1)).toMatchObject({ status: 200, body: { value: { status: 'selesai' } } });
    expect(await milestoneCall(removeMilestone, id, milestoneId, 2)).toMatchObject({ status: 422, body: { code: 'milestone_locked' } });
    expect(await milestoneCall(reopenMilestone, id, milestoneId, 2)).toMatchObject({
      status: 200,
      body: { value: { status: 'belum', completedOn: null } },
    });
  });

  it('gives the board by unit, person, state and text', async () => {
    const one = await make({ name: 'Website' });
    await make({ name: 'Ads', units: ['growth'], leadMemberId: null });
    const over = await make({ name: 'Finished' });
    ok(await call(close.POST, { params: { id: over.id }, body: { expectedRevision: 1 } }));
    const stopped = await make({ name: 'Cancel' });
    ok(await call(cancel.POST, { params: { id: stopped.id }, body: { expectedRevision: 1, reason: 'Berhenti' } }));
    const names = async (options: Call = {}) => ok(await call(board.GET, options)).items.map(({ name }: { name: string }) => name).sort();
    expect(await names()).toEqual(['Ads', 'Website']);
    expect(await names({ query: '?show=berakhir' })).toEqual(['Cancel', 'Finished']);
    expect(await names({ query: '?unit=growth' })).toEqual(['Ads']);
    expect(await names({ query: `?leadMemberId=${memberId}` })).toEqual(['Website']);
    expect(await names({ search: 'web' })).toEqual(['Website']);
    expect(ok(await call(board.GET, { search: 'web' }))).toMatchObject({ items: [{ id: one.id }], limitReached: false });
    for (const query of ['?show=lain', '?unit=lain', '?leadMemberId=x', '?q=web', '?status=batal']) {
      expect((await call(board.GET, { query })).status, query).toBe(400);
    }
  });

  it('shows someone without clients:view the name of the client and nothing else about it', async () => {
    const contact = { clientId, name: 'Sari Rahasia', email: 'sari@rahasia.test', whatsappDigits: '6281398765432' };
    expect((await saveContact(contact, actor, op())).ok).toBe(true);
    const { id } = await make();
    const gone = await saveClient({ name: 'CV Contoh Dua', kind: 'perusahaan', firstSource: 'artikel' }, actor, op());
    if (!gone.ok) throw new Error(gone.reason);
    expect((await anonymizeClient(gone.value.id, actor, op())).ok).toBe(true);

    await as({ projects: { view: true, create: true } });
    const answers = [
      await call(board.GET),
      await call(project.GET, { params: { id } }),
      await call(clientNames.GET),
      await call(board.POST, { body: { input: input() } }),
    ];
    for (const { status, text } of answers) {
      expect(status).toBeLessThan(300);
      for (const secret of ['Sari', 'rahasia', '81398765432']) expect(text).not.toContain(secret);
    }
    expect(answers[1]!.body.value.clientName).toBe('PT Contoh Satu');
    expect(answers[2]!.body.value).toEqual({ items: [{ id: clientId, name: 'PT Contoh Satu' }], limitReached: false });
    for (const q of ['Sari', 'sari@rahasia.test', '0813', '6281398765432']) {
      expect(ok(await call(board.GET, { search: q })).items, q).toEqual([]);
      expect(ok(await call(clientNames.GET, { search: q })).items, q).toEqual([]);
    }
  });

  describe('without finance:view', () => {
    const noMoney = { projects: every, team: every, clients: every, proposals: every, finance: { ...every, view: false } };
    const expectNoMoney = (replies: Reply[]) => {
      for (const { text } of replies) {
        for (const secret of [String(AMOUNT), '"amount"', '"defaultRate"', '"rateUnit"']) expect(text).not.toContain(secret);
      }
    };

    it('no answer of any route tells an amount', async () => {
      const { id } = await make();
      const priced = ok(await add('milestone', id, { amount: AMOUNT }));
      expect(ok(await call(project.GET, { params: { id } })).milestones.items).toMatchObject([{ amount: AMOUNT }]);
      const { id: over } = await make({ model: 'seed' });
      const { id: stopped } = await make({ model: 'seed' });
      for (const each of [over, stopped]) ok(await add('milestone', each, { amount: AMOUNT }));

      await as(noMoney);
      asked = new Set();
      const replies: Reply[] = [];
      const ask = async (handler: RouteHandler, options: Call, status: number) => {
        // This test makes more changes than someone may in a minute.
        await db().execute('DELETE FROM rate_limits');
        const reply = await call(handler, options);
        expect(reply.status, reply.text).toBe(status);
        replies.push(reply);
        return reply.body.value;
      };
      /** Once, again as a repeat, and with another id, so with a revision that is over or a second time. */
      const askAgain = async (handler: RouteHandler, options: Call, statuses: [number, number]) => {
        const body = { operationId: op(), ...options.body };
        const value = await ask(handler, { ...options, body }, statuses[0]);
        await ask(handler, { ...options, body }, statuses[0]);
        expect(replies.at(-1)!.body.replayed).toBe(true);
        await ask(handler, options, statuses[1]);
        return value;
      };
      const step = { params: { id, milestoneId: priced.id } };
      await ask(board.GET, {}, 200);
      await ask(clientNames.GET, {}, 200);
      await ask(assignees.GET, {}, 200);
      await ask(project.GET, { params: { id } }, 200);
      await askAgain(board.POST, { body: { input: input() } }, [201, 201]);
      await askAgain(project.PATCH, { params: { id }, body: { expectedRevision: 1, patch: { name: 'New' } } }, [200, 409]);
      await askAgain(milestone.PATCH, { ...step, body: { expectedRevision: 1, patch: { title: 'Published lagi' } } }, [200, 409]);
      await askAgain(completeMilestone.POST, { ...step, body: { expectedRevision: 2 } }, [200, 409]);
      await ask(milestone.PATCH, { ...step, body: { expectedRevision: 3, patch: { title: 'Lain' } } }, 422);
      await askAgain(reopenMilestone.POST, { ...step, body: { expectedRevision: 3 } }, [200, 409]);
      await ask(removeMilestone.POST, { ...step, body: { expectedRevision: 4 } }, 403);
      for (const kind of kinds) {
        const { list, one, param, input: values, remove } = KINDS[kind];
        const again = kind === 'cycle' ? 422 : 201;
        const item = await askAgain(list.POST, { params: { id }, body: { input: values } }, [201, again]);
        const params = { id, [param]: item.id };
        await askAgain(one.PATCH, { params, body: { expectedRevision: 1, patch: values } }, [200, 409]);
        if (remove && kind !== 'milestone') await askAgain(remove.POST, { params, body: { expectedRevision: 2 } }, [200, 404]);
      }
      const confirmOpenItems = { deliverables: 0, milestones: 1 };
      await ask(close.POST, { params: { id: over }, body: { expectedRevision: 1 } }, 422);
      await askAgain(close.POST, { params: { id: over }, body: { expectedRevision: 1, confirmOpenItems } }, [200, 422]);
      await askAgain(reopen.POST, { params: { id: over }, body: { expectedRevision: 2 } }, [200, 409]);
      const reason = { expectedRevision: 1, reason: 'Berhenti' };
      await ask(cancel.POST, { params: { id: stopped }, body: reason }, 422);
      await askAgain(cancel.POST, { params: { id: stopped }, body: { ...reason, confirmOpenItems } }, [200, 422]);
      await ask(project.GET, { params: { id } }, 200);
      expectNoMoney(replies);

      // A route that is added later has to be asked here too.
      const folder = fileURLToPath(new URL('../../app/api/business/projects', import.meta.url));
      const files = fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('route.ts'));
      for (const file of files) {
        const handlers = Object.entries((await import(`${folder}/${file}`)) as Record<string, RouteHandler>);
        for (const [method, handler] of handlers) expect(asked.has(handler), `${method} ${file}`).toBe(true);
      }

      const stored = await db().select().from(projectMilestones);
      expect(stored.filter(({ amount }) => amount === AMOUNT)).toHaveLength(3);
      expect(stored.find((row) => row.id === priced.id)).toMatchObject({ title: 'Published lagi', amount: AMOUNT, revision: 4 });
    });

    it('nothing that decides about money can be written, with a 403 and without a trace', async () => {
      const { id } = await make();
      const undated = ok(await add('milestone', id, { amount: AMOUNT, dueOn: '2027-01-20' }));
      const dated = ok(await add('milestone', id, { amount: AMOUNT, dueOn: '2027-01-20', billWhen: 'tanggal' }));
      const before = await db().select().from(projectMilestones);
      await as(noMoney);
      const refusals = [
        await add('milestone', id, { amount: AMOUNT }),
        await add('milestone', id, { amount: null }),
        await add('milestone', id, { billWhen: 'tanggal', dueOn: '2027-01-20' }),
        await change('milestone', id, undated.id, 1, { amount: null }),
        await change('milestone', id, undated.id, 1, { billWhen: 'tanggal' }),
        await change('milestone', id, dated.id, 1, { dueOn: '2027-02-20' }),
      ];
      for (const reply of refusals) expect(reply).toMatchObject({ status: 403, body: { code: 'finance_required' } });
      expect(new Set(refusals.map(({ text }) => text)).size).toBe(1);
      expect(await db().select().from(projectMilestones)).toEqual(before);
      // What the form sends back as it was is no change.
      ok(await change('milestone', id, dated.id, 1, { title: 'Lain', billWhen: 'tanggal', dueOn: '2027-01-20' }));
      ok(await change('milestone', id, undated.id, 1, { dueOn: '2027-02-20' }));
    });

    it('no milestone can be removed, and the refusal is the same with and without an amount', async () => {
      const { id } = await make();
      const items = [ok(await add('milestone', id, { amount: AMOUNT })), ok(await add('milestone', id))];
      const remove = (milestoneId: string) => milestoneCall(removeMilestone, id, milestoneId, 1);
      await as({ projects: every });
      const refusals = [];
      for (const item of [...items, { id: op() }]) refusals.push(await remove(item.id));
      expect(refusals[0]).toMatchObject({ status: 403, body: { code: 'forbidden' } });
      expect(new Set(refusals.map(({ text }) => text)).size).toBe(1);
      await as({ projects: { ...every, delete: false }, finance: { view: true } });
      expect((await remove(items[0].id)).status).toBe(403);
      expect(await db().select().from(projectMilestones)).toHaveLength(2);
      await as({ projects: { delete: true }, finance: { view: true } });
      for (const item of items) ok(await remove(item.id));
    });
  });

  it('asks for its own action of projects on every route', async () => {
    const { id } = await make();
    const added = {} as Record<Kind, string>;
    for (const kind of kinds) added[kind] = ok(await add(kind, id)).id;
    asked = new Set();
    const params = { id };
    const body = { expectedRevision: 1 };
    const calls: Record<string, (() => Promise<Reply>)[]> = {
      view: [() => call(board.GET), () => call(project.GET, { params })],
      create: [() => call(board.POST, { body: { input: input() } }), () => call(clientNames.GET), ...kinds.map((kind) => () => add(kind, id))],
      edit: [
        () => call(project.PATCH, { params, body: { ...body, patch: { name: 'Lain' } } }),
        () => call(close.POST, { params, body }),
        () => call(reopen.POST, { params, body }),
        () => milestoneCall(completeMilestone, id, added.milestone, 1),
        () => milestoneCall(reopenMilestone, id, added.milestone, 1),
        ...kinds.map((kind) => () => change(kind, id, added[kind], 1)),
      ],
      delete: [
        () => call(cancel.POST, { params, body: { ...body, reason: 'Berhenti' } }),
        ...kinds.flatMap((kind) => {
          const { remove, param } = KINDS[kind];
          return remove ? [() => call(remove.POST, { params: { id, [param]: added[kind] }, body })] : [];
        }),
      ],
    };
    const before = [await db().select().from(clientProjects), await db().select().from(projectDeliverables)];
    for (const [action, routes] of Object.entries(calls)) {
      await as({ projects: { ...every, [action]: false }, clients: every, team: every, finance: every });
      for (const route of routes) expect((await route()).status, action).toBe(403);
    }
    expect(asked.size).toBe(Object.values(calls).flat().length);
    expect([await db().select().from(clientProjects), await db().select().from(projectDeliverables)]).toEqual(before);
    const [denied] = (await db().select().from(businessAudit)).filter(({ result }) => result === 'denied');
    expect(denied).toMatchObject({ entityType: 'projects', fields: ['projects:view'] });
    // And each is enough on its own.
    await as({ projects: { edit: true } });
    ok(await call(project.PATCH, { params, body: { ...body, patch: { status: 'jeda' } } }));
  });

  it('asks the client to approve a result with projects:publish alone', async () => {
    const { id } = await make();
    const item = ok(await add('deliverable', id, { linkUrl: 'https://contoh.test/hasil' }));
    const send = (deliverableId = item.id) =>
      call(requestReview.POST, { params: { id: deliverableId }, body: { expectedRevision: 1, reviewPointId: null } });
    await as({ projects: { ...every, publish: false } });
    expect((await send()).status).toBe(403);
    await as({ projects: { publish: true } });
    expect((await send(op())).status).toBe(404);
    expect(ok(await send())).toEqual({ linkId: expect.any(String), rawToken: expect.stringMatching(/^[\w-]{43}$/) });
    expect(await send()).toMatchObject({ status: 409 });
  });

  it('answers 404 for what does not exist', async () => {
    const { id } = await make();
    for (const params of [{ id: op() }, { id: 'x' }]) {
      expect((await call(project.GET, { params })).status).toBe(404);
      expect((await call(project.PATCH, { params, body: { expectedRevision: 1, patch: { name: 'x' } } })).status).toBe(404);
      expect((await call(close.POST, { params, body: { expectedRevision: 1 } })).status).toBe(404);
      expect((await add('deliverable', params.id)).status).toBe(404);
    }
    for (const kind of kinds) {
      for (const itemId of [op(), 'x']) expect((await change(kind, id, itemId, 1)).status, kind).toBe(404);
    }
  });
});
