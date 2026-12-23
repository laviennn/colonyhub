import {
  getPostgresDb,
  saveClient,
  createProject,
  saveDeliverable,
  teamMembers,
  type Actor,
  type MenuPermissionFlags,
} from '@colonyhub/db';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as assignees from '@/app/api/business/projects/assignees/route';
import * as deactivate from '@/app/api/business/team/[id]/deactivate/route';
import * as member from '@/app/api/business/team/[id]/route';
import * as accounts from '@/app/api/business/team/accounts/route';
import * as team from '@/app/api/business/team/route';
import { requireApiUser } from '@/lib/session';
import { signInWith } from './accounts-fixture';
import { callRoute as call, type Reply } from './api-call';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const RATE = { defaultRate: 7_654_321, rateUnit: 'jam' };
const input = { name: 'Rina Contoh', kind: 'freelancer', units: ['creative'] };
const contacts = { email: 'rina@rahasia.test', whatsappDigits: '6281398765432' };
const op = () => crypto.randomUUID();
const every = { view: true, create: true, edit: true, delete: true };

describe.skipIf(!databaseUrl)('team routes', () => {
  let actor: Actor;
  let id: string;

  beforeAll(() => {
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
    vi.stubEnv('DATABASE_URL', databaseUrl);
  });
  beforeEach(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    const admin = await signInWith('superadmin');
    session.token = admin.token;
    actor = { userId: admin.user.id, label: admin.user.email, correlationId: 'tes' };
    const made = await call(team.POST, { body: { input: { ...input, ...contacts, ...RATE } } });
    expect(made).toMatchObject({ status: 201, body: { value: RATE } });
    id = made.body.value.id;
  });
  afterAll(() => vi.unstubAllEnvs());

  const as = async (grants: Record<string, Partial<MenuPermissionFlags>>) => {
    const signedIn = await signInWith(grants);
    session.token = signedIn.token;
    return signedIn;
  };
  const patch = (expectedRevision: number, more: object = {}, operationId = op()) =>
    call(member.PATCH, { params: { id }, body: { operationId, expectedRevision, patch: { ...input, ...more } } });
  const stop = (expectedRevision: number, operationId = op()) =>
    call(deactivate.POST, { params: { id }, body: { operationId, expectedRevision } });
  const storedMembers = () => getPostgresDb().select().from(teamMembers);

  it('no answer tells a rate without finance:view, and saving keeps it', async () => {
    await as({ team: every, projects: every, finance: { ...every, view: false } });
    const [first, second] = [op(), op()];
    const replies: [Reply, number][] = [
      [await call(team.GET), 200],
      [await call(member.GET, { params: { id } }), 200],
      [await call(assignees.GET), 200],
      [await call(accounts.GET), 200],
      [await call(team.POST, { body: { input } }), 201],
      [await patch(1, { name: 'Rina Baru' }, first), 200],
      [await patch(1, { name: 'Rina Baru' }, first), 200],
      [await patch(1), 409],
      [await stop(2, second), 200],
      [await stop(2, second), 200],
      [await stop(2), 409],
      [await stop(3), 422],
    ];
    for (const [{ status, text }, expected] of replies) {
      expect(status, text).toBe(expected);
      for (const secret of ['7654321', 'defaultRate', 'rateUnit']) expect(text).not.toContain(secret);
    }
    for (const more of [RATE, { defaultRate: null, rateUnit: null }, { rateUnit: 'bulan' }]) {
      expect(await patch(3, more)).toMatchObject({ status: 403, body: { code: 'finance_required' } });
    }
    expect((await storedMembers()).find((row) => row.id === id)).toMatchObject({ name: 'Rina Baru', revision: 3, ...RATE });
  });

  it('gives contacts to team:view only, and work to whoever may see projects', async () => {
    const client = await saveClient({ name: 'PT Contoh Satu', kind: 'perusahaan', firstSource: 'instagram' }, actor, op());
    if (!client.ok) throw new Error(client.reason);
    const project = await createProject(
      { clientId: client.value.id, name: 'Website', model: 'seed', units: ['creative'], startOn: '2027-01-08' },
      actor,
      op(),
    );
    if (!project.ok) throw new Error(project.reason);
    const work = { projectId: project.value.id, unit: 'creative' as const, title: 'Logo', status: 'dikerjakan' as const, assigneeId: id };
    expect((await saveDeliverable(work, actor, op())).ok).toBe(true);

    await as({ projects: { view: true } });
    expect((await call(assignees.GET)).body.value).toEqual({
      items: [{ id, name: 'Rina Contoh', status: 'aktif', maxActive: 5, active: 1, dueThisWeek: 0, overdue: 0, state: 'longgar' }],
      limitReached: false,
    });
    expect((await call(team.GET)).status).toBe(403);
    expect((await call(member.GET, { params: { id } })).status).toBe(403);

    await as({ team: { view: true } });
    expect((await call(team.GET)).body.value.items).toMatchObject([{ member: contacts, active: 1 }]);
    expect((await call(member.GET, { params: { id } })).body.value).toMatchObject({ member: contacts, active: 1, work: null });
    await as({ team: { view: true }, projects: { view: true } });
    expect((await call(member.GET, { params: { id } })).body.value.work.items).toMatchObject([{ title: 'Logo', clientName: 'PT Contoh Satu' }]);
  });

  it('links an account by id and name, without changing what it may do or locking it out', async () => {
    const linked = await as({ projects: { view: true } });
    const editor = await as({ team: { view: true, edit: true } });
    const offered = await call(accounts.GET, { query: `?memberId=${id}` });
    expect(offered.body.value.items).toHaveLength(3);
    for (const item of offered.body.value.items) expect(Object.keys(item)).toEqual(['id', 'name']);
    expect(await patch(1, { userId: linked.user.id })).toMatchObject({ status: 200, body: { value: { userId: linked.user.id } } });

    await as({ team: every });
    expect((await stop(2)).status).toBe(200);
    session.token = linked.token;
    const now = await requireApiUser();
    expect(now.ok && now.user).toMatchObject({ id: linked.user.id, permissions: linked.user.permissions, isSuperAdmin: false });
    expect([(await call(assignees.GET)).status, (await call(team.GET)).status]).toEqual([200, 403]);
    session.token = editor.token;
    expect((await call(accounts.GET)).body.value.items.map((item: { id: string }) => item.id)).not.toContain(linked.user.id);
  });

  it('asks for its own action of the team on every route', async () => {
    const calls = {
      view: [() => call(team.GET), () => call(member.GET, { params: { id } })],
      create: [() => call(team.POST, { body: { input } })],
      edit: [() => patch(1, { name: 'Lain' }), () => call(accounts.GET)],
      delete: [() => stop(1)],
    };
    const before = await storedMembers();
    for (const [action, routes] of Object.entries(calls)) {
      await as({ team: { ...every, [action]: false }, projects: { ...every, view: true }, finance: every });
      for (const route of routes) expect((await route()).status, action).toBe(403);
    }
    await as({ team: every, finance: every });
    expect((await call(assignees.GET)).status).toBe(403);
    // Stopping someone is not part of editing.
    expect(await patch(1, { status: 'nonaktif' })).toMatchObject({ status: 422, body: { code: 'member_deactivate_separately' } });
    expect(await storedMembers()).toEqual(before);
    for (const other of [op(), 'x']) expect((await call(member.GET, { params: { id: other } })).status).toBe(404);
  });
});
