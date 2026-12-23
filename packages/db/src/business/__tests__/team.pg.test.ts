import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { DeliverableStatus, IsoDate, TeamMemberInput } from '@colonyhub/content/business';
import {
  businessAudit,
  clientProjects,
  createProject,
  deactivateTeamMember,
  getPostgresDb,
  getProject,
  LIST_LIMIT,
  listAssignees,
  listLinkableAccounts,
  listMemberWork,
  projectDeliverables,
  saveDeliverable,
  saveTeamMember,
  teamLoad,
  teamMembers,
  users,
  type TeamMemberRecord,
} from '../../index';
import { databaseUrl, done, op, refused, useClientDatabase } from './client-fixtures';

const RATE = { defaultRate: 7_654_321, rateUnit: 'jam' } as const;
/** A Wednesday. Its week goes from 2027-01-18 to 2027-01-24. */
const TODAY = '2027-01-20';

describe.skipIf(!databaseUrl)('team', () => {
  const { state, addClient, overlapOn } = useClientDatabase();
  const db = () => getPostgresDb();

  const save = (more: Partial<TeamMemberInput> & { id?: string; expectedRevision?: number } = {}) =>
    saveTeamMember({ name: 'Rina Contoh', kind: 'tim', units: ['creative'], ...more }, state.actor, op());
  const change = (member: TeamMemberRecord, more: Partial<TeamMemberInput>) =>
    save({ id: member.id, expectedRevision: member.revision, ...more });
  const deactivate = ({ id, revision }: TeamMemberRecord) => deactivateTeamMember(id, revision, state.actor, op());
  const memberNow = async (id: string) => (await db().select().from(teamMembers).where(eq(teamMembers.id, id)))[0]!;
  const addProject = async () => {
    const { id: clientId } = await addClient();
    const input = { clientId, name: 'Website', model: 'seed' as const, units: ['creative' as const], startOn: '2027-01-08' };
    return done(createProject(input, state.actor, op()));
  };
  const assign = (projectId: string, assigneeId: string) =>
    saveDeliverable({ projectId, unit: 'creative', title: 'Logo', assigneeId }, state.actor, op());
  const work = (projectId: string, assigneeId: string, status: DeliverableStatus, dueOn: IsoDate | null = null) =>
    db().insert(projectDeliverables).values({ projectId, unit: 'creative', title: `${status} ${dueOn}`, status, assigneeId, dueOn, sort: 1 });

  it('keeps what is left out, clears null, and audits only the names of fields', async () => {
    const made = await done(save({ ...RATE, email: 'rina@contoh.test', whatsappDigits: '6281234567890' }));
    expect(made).toMatchObject({ maxActive: 5, status: 'aktif', userId: null, revision: 1, ...RATE });
    const saved = await done(change(made, { name: 'Rina Baru', email: null }));
    expect(saved).toMatchObject({ name: 'Rina Baru', email: null, whatsappDigits: '6281234567890', revision: 2, ...RATE });
    expect(await change(made, { name: 'Lama' })).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
    expect(await save({ id: crypto.randomUUID(), expectedRevision: 1 })).toEqual({ ok: false, reason: 'not_found' });
    const audit = await db().select().from(businessAudit);
    expect(audit.map(({ action, fields }) => [action, fields])).toEqual([
      ['team_member.create', []],
      ['team_member.update', ['name', 'email']],
    ]);
  });

  it('has a rate and its unit, or neither', async () => {
    expect(await save({ defaultRate: 1 })).toEqual(refused('rate_incomplete'));
    expect(await save({ rateUnit: 'jam' })).toEqual(refused('rate_incomplete'));
    const made = await done(save(RATE));
    expect(await change(made, { defaultRate: null })).toEqual(refused('rate_incomplete'));
    expect(await change(made, { rateUnit: null })).toEqual(refused('rate_incomplete'));
    const raised = await done(change(made, { defaultRate: 8_000_000 }));
    expect(raised).toMatchObject({ defaultRate: 8_000_000, rateUnit: 'jam' });
    expect(await done(change(raised, { defaultRate: null, rateUnit: null }))).toMatchObject({ defaultRate: null, rateUnit: null });
  });

  it('stops someone by the action of its own only, and takes them back with a save', async () => {
    const made = await done(save());
    expect(await change(made, { status: 'nonaktif' })).toEqual(refused('member_deactivate_separately'));
    expect(await save({ status: 'nonaktif' })).toEqual(refused('member_deactivate_separately'));
    const stopped = await done(deactivate(made));
    expect(stopped).toMatchObject({ status: 'nonaktif', revision: 2 });
    expect(await deactivate(made)).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
    expect(await deactivate(stopped)).toEqual(refused('member_deactivated'));
    // Saving something else does not bring them back by accident.
    const renamed = await done(change(stopped, { name: 'Rina Baru' }));
    expect(renamed.status).toBe('nonaktif');
    expect((await done(change(renamed, { status: 'aktif' }))).status).toBe('aktif');
  });

  describe('accounts', () => {
    it('belong to one member at most, also when two take one at the same moment', async () => {
      const userId = state.other.userId!;
      const results = await overlapOn('users', userId, () => save({ userId }), () => save({ userId: userId.toUpperCase() }));
      expect(results).toEqual([expect.objectContaining({ ok: true }), refused('account_taken')]);
      expect(await db().select().from(teamMembers)).toMatchObject([{ userId }]);
      for (const id of [state.disabledId, crypto.randomUUID()]) expect(await save({ userId: id })).toEqual(refused('account_not_found'));
    });

    it('stay exactly as they are when linked, unlinked and when the member stops', async () => {
      const before = await db().select().from(users).orderBy(users.id);
      const linked = await done(save({ userId: state.other.userId }));
      const stopped = await done(deactivate(linked));
      expect(stopped.userId).toBe(state.other.userId);
      await done(change(stopped, { userId: null }));
      expect(await db().select().from(users).orderBy(users.id)).toEqual(before);
    });

    it('are offered by id and name while they are free, next to the one the member has', async () => {
      const [mine, free] = [state.actor.userId!, state.other.userId!];
      const member = await done(save({ userId: mine }));
      expect(await listLinkableAccounts()).toEqual({ items: [{ id: free, name: 'dua' }], limitReached: false });
      expect((await listLinkableAccounts({ memberId: member.id })).items).toEqual([{ id: free, name: 'dua' }, { id: mine, name: 'satu' }]);
    });
  });

  describe('someone who stops', () => {
    it('keeps the work they have, marked, and gets nothing new', async () => {
      const { id } = await addProject();
      const member = await done(save());
      await done(assign(id, member.id));
      await work(id, member.id, 'selesai');
      expect((await listMemberWork(member.id)).items).toMatchObject([{ title: 'Logo', needsNewAssignee: false }]);
      await done(deactivate(member));
      expect(await assign(id, member.id)).toEqual(refused('member_inactive'));
      expect((await listMemberWork(member.id)).items).toMatchObject([
        { title: 'Logo', projectName: 'Website', projectStatus: 'berjalan', clientName: 'PT Contoh Satu', needsNewAssignee: true },
      ]);
      expect((await getProject(id))!.deliverables.items[0]).toMatchObject({ assigneeId: member.id, assigneeStatus: 'nonaktif' });
    });

    it('gets no work that is given at the same moment, unless it came first', async () => {
      const { id } = await addProject();
      const late = await done(save());
      expect(await overlapOn('team_members', late.id, () => deactivate(late), () => assign(id, late.id))).toEqual([
        expect.objectContaining({ ok: true }),
        refused('member_inactive'),
      ]);
      const early = await done(save());
      expect(await overlapOn('team_members', early.id, () => assign(id, early.id), () => deactivate(early))).toEqual([
        expect.objectContaining({ ok: true }),
        expect.objectContaining({ ok: true }),
      ]);
      expect((await memberNow(early.id)).status).toBe('nonaktif');
      expect((await db().select().from(projectDeliverables)).map(({ assigneeId }) => assigneeId)).toEqual([early.id]);
    });
  });

  describe('teamLoad', () => {
    it('counts work in projects that run, and dates by the week from Monday to Sunday', async () => {
      const running = await addProject();
      const paused = await addProject();
      const closed = await addProject();
      await db().update(clientProjects).set({ status: 'jeda' }).where(eq(clientProjects.id, paused.id));
      await db().update(clientProjects).set({ status: 'selesai', closedOn: TODAY }).where(eq(clientProjects.id, closed.id));
      const member = await done(save({ maxActive: 2 }));
      const idle = await done(save({ name: 'Budi Contoh' }));
      const stopped = await done(deactivate(await done(save({ name: 'Adi Contoh' }))));

      await work(running.id, member.id, 'dikerjakan', '2027-01-17'); // Sunday before
      await work(running.id, member.id, 'review', '2027-01-18'); // Monday
      await work(running.id, member.id, 'belum', TODAY);
      await work(running.id, member.id, 'belum', '2027-01-24'); // Sunday
      await work(running.id, member.id, 'belum', '2027-01-25'); // Monday after
      await work(running.id, member.id, 'belum');
      await work(running.id, member.id, 'selesai', '2027-01-18');
      for (const { id } of [paused, closed]) await work(id, member.id, 'dikerjakan', '2027-01-18');

      const { items, limitReached } = await teamLoad(TODAY);
      expect(limitReached).toBe(false);
      expect(items.map(({ member: { id }, ...load }) => [id, load])).toEqual([
        [idle.id, { active: 0, dueThisWeek: 0, overdue: 0, state: 'longgar' }],
        [member.id, { active: 2, dueThisWeek: 3, overdue: 2, state: 'penuh' }],
        [stopped.id, { active: 0, dueThisWeek: 0, overdue: 0, state: 'longgar' }],
      ]);
      await work(running.id, member.id, 'dikerjakan');
      expect((await teamLoad(TODAY, { memberId: member.id })).items).toMatchObject([{ active: 3, state: 'berlebih' }]);
      // Paused work is listed, work of a project that is over is not.
      expect((await listMemberWork(member.id)).items.map(({ projectId }) => projectId)).toContain(paused.id);
      expect((await listMemberWork(member.id)).items).toHaveLength(8);
      expect((await listAssignees(TODAY)).items[1]).toEqual({
        id: member.id,
        name: 'Rina Contoh',
        status: 'aktif',
        maxActive: 2,
        active: 3,
        dueThisWeek: 3,
        overdue: 2,
        state: 'berlebih',
      });
    });

    it('reads any number of people with one query, up to its limit', async () => {
      await db().insert(teamMembers).values(Array.from({ length: LIST_LIMIT + 1 }, (_, n) => ({ name: `Orang ${n}`, kind: 'tim' as const })));
      const session = Object.getPrototypeOf((db() as unknown as { _: { session: object } })._.session);
      const queries = vi.spyOn(session, 'prepareQuery');
      const { items, limitReached } = await teamLoad(TODAY);
      expect(queries).toHaveBeenCalledTimes(1);
      queries.mockRestore();
      expect([items.length, limitReached]).toEqual([LIST_LIMIT, true]);
    });
  });
});
