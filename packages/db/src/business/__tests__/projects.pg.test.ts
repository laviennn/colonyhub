import crypto from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUuid, todayJakarta, type OpenItems, type ProposalDraft } from '@colonyhub/content/business';
import {
  anonymizeClient,
  businessAudit,
  businessOperations,
  cancelProject,
  clientProjects,
  clients,
  closeProject,
  completeMilestone,
  createReviewLink,
  createProject,
  createProjectFromProposal,
  getClient,
  getLead,
  getPostgresDb,
  getProject,
  LIST_LIMIT,
  listClients,
  listProjectBoard,
  projectCycles,
  projectDeliverables,
  projectLinks,
  projectMilestones,
  projectReviewPoints,
  proposalVersions,
  removeDeliverable,
  removeMilestone,
  removeProjectLink,
  removeReviewPoint,
  reopenMilestone,
  reopenProject,
  reviewDecisions,
  saveCycle,
  saveDeliverable,
  saveMilestone,
  saveProjectLink,
  saveReviewPoint,
  teamMembers,
  updateLead,
  updateProject,
  type ProjectRecord,
} from '../../index';
import { databaseUrl, done, op, refused } from './client-fixtures';
import { answered, decide, readyDraft, stored, useProposalDatabase } from './proposal-fixtures';

const NOT_FOUND = { ok: false, reason: 'not_found' };
const conflictAt = (currentRevision: number) => ({ ok: false, reason: 'conflict', currentRevision });

describe.skipIf(!databaseUrl)('projects', () => {
  const { state, addClient, addContact, addLead, addSent, proposalNow, overlap } = useProposalDatabase();
  const db = () => getPostgresDb();

  afterEach(() => {
    vi.useRealTimers();
  });

  const projectRows = () => db().select().from(clientProjects).orderBy(asc(clientProjects.createdAt));
  const projectNow = async (id: string) => (await db().select().from(clientProjects).where(eq(clientProjects.id, id)))[0]!;
  const milestoneRows = (projectId: string) =>
    db().select().from(projectMilestones).where(eq(projectMilestones.projectId, projectId)).orderBy(asc(projectMilestones.sort));
  const auditOf = (action: string) => db().select().from(businessAudit).where(eq(businessAudit.action, action));

  async function addProject(overrides: Partial<Parameters<typeof createProject>[0]> = {}): Promise<ProjectRecord> {
    const clientId = overrides.clientId ?? (await addClient()).id;
    return done(
      createProject(
        { name: 'Website baru', model: 'seed', units: ['creative'], startOn: '2027-01-08', ...overrides, clientId },
        state.actor,
        op(),
      ),
    );
  }
  async function addMember(name = 'Rina Contoh', status: 'aktif' | 'nonaktif' = 'aktif'): Promise<string> {
    const [member] = await db().insert(teamMembers).values({ name, kind: 'tim', status }).returning();
    return member!.id;
  }
  const deliverable = (projectId: string, more: Partial<Parameters<typeof saveDeliverable>[0]> = {}) =>
    saveDeliverable({ projectId, unit: 'creative', title: 'Logo', ...more }, state.actor, op());
  const milestone = (projectId: string, more: Partial<Parameters<typeof saveMilestone>[0]> = {}, canSeeMoney = true) =>
    saveMilestone({ projectId, title: 'Tayang', ...more }, { canSeeMoney }, state.actor, op());
  const complete = (projectId: string, id: string, expectedRevision = 1) =>
    completeMilestone({ projectId, id, expectedRevision }, state.actor, op());
  const update = (project: ProjectRecord, patch: Parameters<typeof updateProject>[1]) =>
    updateProject(project.id, patch, project.revision, state.actor, op());
  const reopenStep = (projectId: string, id: string, expectedRevision: number) =>
    reopenMilestone({ projectId, id, expectedRevision }, state.actor, op());
  const point = (projectId: string, more: Partial<Parameters<typeof saveReviewPoint>[0]> = {}) =>
    saveReviewPoint({ projectId, title: 'Tinjau desain', plannedOn: '2027-01-20', ...more }, state.actor, op());
  const link = (projectId: string, more: Partial<Parameters<typeof saveProjectLink>[0]> = {}) =>
    saveProjectLink({ projectId, label: 'Figma', url: 'https://contoh.test/a', ...more }, state.actor, op());
  const items = (deliverables: number, milestones: number) => ({ deliverables, milestones });
  const close = (project: ProjectRecord, confirmOpenItems?: OpenItems) =>
    closeProject(project.id, { confirmOpenItems }, project.revision, state.actor, op());
  const cancel = (project: ProjectRecord, reason = 'Klien berhenti', confirmOpenItems?: OpenItems) =>
    cancelProject(project.id, { reason, confirmOpenItems }, project.revision, state.actor, op());
  const reopen = (project: ProjectRecord) => reopenProject(project.id, project.revision, state.actor, op());
  /** The question that names how much is unfinished. */
  const asksFor = (deliverables: number, milestones: number) =>
    expect.objectContaining({ ok: false, code: 'open_items', openItems: items(deliverables, milestones) });

  /** Approves a proposal and gives the project it makes. */
  async function approve(draft: ProposalDraft = readyDraft()) {
    const sent = await addSent({ draft, validUntil: '2099-01-01' });
    expect(await decide(sent.rawToken, 'setuju')).toEqual(stored());
    const [project] = (await projectRows()).slice(-1);
    return { ...sent, project: project! };
  }

  describe('an approved proposal', () => {
    it('becomes one project with its scope as deliverables and its installments as milestones', async () => {
      const headings = [{ id: randomUuid(), title: 'Desain', unit: 'creative' as const }];
      const six = [1, 2, 3, 4, 5, 6].map((n) => ({ id: randomUuid(), headingId: headings[0]!.id, text: `Cakupan ${n}` }));
      const draft = readyDraft({ headings, scope: six, units: ['creative'] });
      const { project, lead, proposal } = await approve(draft);
      expect(await projectRows()).toHaveLength(1);
      expect(project).toMatchObject({
        clientId: lead.clientId,
        leadId: lead.id,
        name: 'Website perusahaan',
        model: 'seed',
        units: ['creative'],
        stage: 'discover',
        status: 'berjalan',
        startOn: todayJakarta(),
        dueOn: null,
        closedOn: null,
      });
      const detail = (await getProject(project.id))!;
      expect(detail).toMatchObject({ clientName: 'PT Contoh Satu', leadMemberName: null });
      expect(detail.proposal).toEqual({ id: proposal.id, number: proposal.number, versionNo: 1 });
      expect(detail.deliverables.items.map(({ title, status, sourceScopeId }) => [title, status, sourceScopeId])).toEqual(
        six.map(({ id, text }) => [text, 'belum', id]),
      );
      expect(detail.milestones.items).toMatchObject([
        { title: 'Termin', amount: 5_000_000, billWhen: 'tanggal', dueOn: todayJakarta(), sourceInstallmentId: draft.installments[0]!.id },
        { title: 'Website tayang', amount: 5_000_000, billWhen: 'selesai', dueOn: null, sourceInstallmentId: draft.installments[1]!.id },
      ]);
      expect(detail.cycles.items).toEqual([]);
      const [entry] = await auditOf('project.create');
      expect(entry).toMatchObject({ entityId: project.id, actorId: null, actorLabel: 'klien' });
    });

    it('uses what the client approved, not what became of the draft', async () => {
      const { rawToken, proposal } = await addSent();
      await state.sql`UPDATE proposals SET title = 'Lain', draft_json = '{}' WHERE id = ${proposal.id}`;
      expect(await decide(rawToken, 'setuju')).toEqual(stored());
      expect(await projectRows()).toMatchObject([{ name: 'Website perusahaan', units: ['strategy', 'creative'] }]);
    });

    it('stays one project when the answer is sent again', async () => {
      const { rawToken, lead, project } = await approve();
      expect(await decide(rawToken, 'setuju')).toEqual(answered('diulang'));
      const other = await addSent();
      const again = () => decide(other.rawToken, 'setuju');
      expect(await overlap(other.lead.clientId, again, again)).toEqual([stored(), answered('diulang')]);
      expect(await projectRows()).toHaveLength(2);
      const repeated = await db().transaction((tx) =>
        createProjectFromProposal(tx, {
          proposalVersionId: project.proposalVersionId!,
          actor: state.actor,
          today: todayJakarta(),
        }),
      );
      expect([repeated, (await projectRows()).length]).toEqual([project.id, 2]);
      expect(lead.clientId).toBe(project.clientId);
    });

    it('makes no project of a revision or a rejection', async () => {
      for (const decision of ['revisi', 'tolak'] as const) await decide((await addSent()).rawToken, decision);
      expect(await projectRows()).toEqual([]);
    });

    it.each(['client_projects', 'project_deliverables', 'project_milestones', 'project_cycles'])(
      'takes the whole decision back when %s cannot be stored',
      async (table) => {
        const { rawToken, proposal, lead } = await addSent({
          draft: readyDraft({ model: 'grow', units: ['strategy', 'creative'] }),
          validUntil: '2099-01-01',
        });
        const before = [await proposalNow(proposal.id), await getLead(lead.id), (await getClient(lead.clientId))!.client];
        await state.sql.unsafe(`
          CREATE FUNCTION fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'rusak'; END $$;
          CREATE TRIGGER fail BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION fail();`);
        await expect(decide(rawToken, 'setuju')).rejects.toThrow();
        expect(await db().select().from(reviewDecisions)).toEqual([]);
        expect([await proposalNow(proposal.id), await getLead(lead.id), (await getClient(lead.clientId))!.client]).toEqual(before);
        expect((await proposalNow(proposal.id)).status).toBe('terkirim');
        for (const rows of [projectRows(), db().select().from(projectDeliverables), db().select().from(projectMilestones)]) {
          expect(await rows).toEqual([]);
        }
        await state.sql.unsafe(`DROP TRIGGER fail ON ${table}`);
        expect(await decide(rawToken, 'setuju')).toEqual(stored());
        expect(await projectRows()).toHaveLength(1);
      },
    );

    it('never bills something else than the client approved', async () => {
      const { rawToken, proposal } = await addSent();
      await state.sql.unsafe('ALTER TABLE proposal_versions DISABLE TRIGGER proposal_versions_final');
      await state.sql`UPDATE proposal_versions SET content_json = jsonb_set(content_json, '{installments,0,amount}', '1')`;
      await expect(decide(rawToken, 'setuju')).rejects.toThrow(/add up/);
      expect(await proposalNow(proposal.id)).toEqual(proposal);
      expect(await projectRows()).toEqual([]);
    });

    it('starts Grow in improve with its first month, and Scale without one', async () => {
      const monthly = { startsOn: '2027-03-15', months: null, issueDay: 1 };
      const grow = await approve(readyDraft({ model: 'grow', monthly }));
      expect(grow.project.stage).toBe('improve');
      expect((await getProject(grow.project.id))!.cycles.items).toMatchObject([{ period: '2027-03', status: 'berjalan', focus: '' }]);
      // A month that is over cannot be the first one.
      const past = await approve(readyDraft({ model: 'grow', monthly: { ...monthly, startsOn: '2026-01-15' } }));
      expect((await getProject(past.project.id))!.cycles.items).toMatchObject([{ period: todayJakarta().slice(0, 7) }]);
      const now = await approve(readyDraft({ model: 'grow', monthly: { ...monthly, startsOn: null } }));
      expect((await getProject(now.project.id))!.cycles.items).toMatchObject([{ period: todayJakarta().slice(0, 7) }]);
      const scale = await approve(readyDraft({ model: 'scale', monthly }));
      expect(scale.project.stage).toBe('discover');
      expect((await getProject(scale.project.id))!.cycles.items).toEqual([]);
    });

    it('counts the days and months of Jakarta, also just after midnight there', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-31T16:59:59.999Z') });
      const before = await approve(readyDraft({ model: 'grow' }));
      vi.setSystemTime(new Date('2027-01-31T17:00:00.000Z'));
      const after = await approve(readyDraft({ model: 'grow' }));
      for (const [{ project }, day] of [[before, '2027-01-31'], [after, '2027-02-01']] as const) {
        expect(project.startOn).toBe(day);
        expect((await milestoneRows(project.id))[0]).toMatchObject({ billWhen: 'tanggal', dueOn: day });
        expect((await getProject(project.id))!.cycles.items).toMatchObject([{ period: day.slice(0, 7) }]);
      }
    });

    it('works without a lead', async () => {
      const { rawToken, proposal } = await addSent();
      await state.sql`UPDATE proposals SET lead_id = NULL WHERE id = ${proposal.id}`;
      expect(await decide(rawToken, 'setuju')).toEqual(stored());
      expect(await projectRows()).toMatchObject([{ leadId: null }]);
    });
  });

  describe('createProject', () => {
    it('makes a project without a proposal, and the client a client', async () => {
      const lead = await addLead();
      const memberId = await addMember();
      const project = await addProject({ clientId: lead.clientId, leadId: lead.id, leadMemberId: memberId, dueOn: '2027-02-01' });
      expect(project).toMatchObject({ proposalVersionId: null, leadId: lead.id, stage: 'discover', status: 'berjalan', dueOn: '2027-02-01' });
      expect((await getClient(lead.clientId))!.client.stage).toBe('klien');
      expect(await getProject(project.id)).toMatchObject({ proposal: null, leadMemberName: 'Rina Contoh' });
      expect(await auditOf('project.create')).toMatchObject([{ entityId: project.id, actorId: state.actor.userId }]);
    });

    it('gives a Grow project the month it starts in', async () => {
      const { id, stage } = await addProject({ model: 'grow', startOn: '2026-11-30' });
      expect(stage).toBe('improve');
      expect((await getProject(id))!.cycles.items).toMatchObject([{ period: '2026-11' }]);
    });

    it('makes one project when it is sent twice', async () => {
      const { id: clientId } = await addClient();
      const operationId = op();
      const send = () =>
        createProject({ clientId, name: 'Website', model: 'seed', units: ['creative'], startOn: '2027-01-08' }, state.actor, operationId);
      const results = await overlap(clientId, send, send);
      expect(results).toMatchObject([{ ok: true, replayed: false }, { ok: true, replayed: true }]);
      expect(await projectRows()).toHaveLength(1);
    });

    it('refuses what does not fit together', async () => {
      const { id: clientId } = await addClient();
      const input = { clientId, name: 'Website', model: 'seed' as const, units: ['creative' as const], startOn: '2027-01-08' };
      const attempt = (more: object) => createProject({ ...input, ...more }, state.actor, op());
      expect(await attempt({ clientId: crypto.randomUUID() })).toEqual(NOT_FOUND);
      expect(await attempt({ leadId: (await addLead()).id })).toEqual(refused('lead_not_found'));
      expect(await attempt({ leadMemberId: crypto.randomUUID() })).toEqual(refused('member_not_found'));
      expect(await attempt({ leadMemberId: await addMember('Dedi Contoh', 'nonaktif') })).toEqual(refused('member_inactive'));
      expect(await attempt({ dueOn: '2027-01-07' })).toEqual(refused('due_before_start'));
      expect(await projectRows()).toEqual([]);
      expect((await getClient(clientId))!.client.stage).toBe('prospek');
    });
  });

  describe('updateProject', () => {
    it('keeps what is left out, clears null and audits only field names', async () => {
      const project = await addProject({ notes: 'Rahasia', dueOn: '2027-02-01' });
      const saved = await done(update(project, { name: 'Nama baru', dueOn: null }));
      expect(saved).toMatchObject({ name: 'Nama baru', dueOn: null, notes: 'Rahasia', units: ['creative'], revision: 2 });
      expect(await auditOf('project.update')).toMatchObject([{ entityId: project.id, fields: ['name', 'dueOn'] }]);
      expect(await update(project, { name: 'Lama' })).toEqual(conflictAt(2));
      expect(await updateProject(crypto.randomUUID(), { name: 'x' }, 1, state.actor, op())).toEqual(NOT_FOUND);
      expect(await updateProject('x', { name: 'x' }, 1, state.actor, op())).toEqual(NOT_FOUND);
    });

    it('moves to any stage and back, also while paused', async () => {
      let project = await addProject();
      for (const patch of [{ stage: 'create' }, { status: 'jeda' }, { stage: 'define' }, { status: 'berjalan' }] as const) {
        project = await done(update(project, patch));
        expect(project).toMatchObject(patch);
      }
    });

    it('checks both dates, also when only one is sent', async () => {
      const project = await addProject({ dueOn: '2027-02-01' });
      expect(await update(project, { startOn: '2027-02-02' })).toEqual(refused('due_before_start'));
      expect(await update(project, { dueOn: '2027-01-07' })).toEqual(refused('due_before_start'));
      await done(update(project, { startOn: '2027-03-01', dueOn: '2027-03-01' }));
    });

    it('keeps every unit that a deliverable uses, whatever its status', async () => {
      const project = await addProject({ units: ['creative', 'growth', 'social'] });
      const item = await done(deliverable(project.id, { status: 'selesai' }));
      expect(await update(project, { units: ['growth', 'social'] })).toEqual(refused('unit_in_use'));
      expect(await update(project, { units: ['social', 'creative'] })).toMatchObject({ ok: true, value: { units: ['social', 'creative'] } });
      await done(deliverable(project.id, { id: item.id, expectedRevision: 1, unit: 'social' }));
      const now = await projectNow(project.id);
      expect(await update(now, { units: ['creative'] })).toEqual(refused('unit_in_use'));
      expect(await update(now, { units: ['social'] })).toMatchObject({ ok: true });
    });

    it('never loses a unit while a deliverable of it is being added, in either order', async () => {
      for (const isAddedFirst of [true, false]) {
        const project = await addProject({ units: ['creative', 'growth'] });
        const add = () => deliverable(project.id);
        const drop = () => update(project, { units: ['growth'] });
        const [first, second] = isAddedFirst ? [add, drop] : [drop, add];
        const results = await overlap<unknown[]>(project.clientId, first!, second!);
        expect(results).toEqual([
          expect.objectContaining({ ok: true }),
          refused(isAddedFirst ? 'unit_in_use' : 'unit_not_in_project'),
        ]);
      }
    });

    it('takes active people only, but keeps the one who is there', async () => {
      const memberId = await addMember();
      const project = await addProject({ leadMemberId: memberId });
      await db().update(teamMembers).set({ status: 'nonaktif' });
      expect(await update(project, { leadMemberId: memberId, name: 'Baru' })).toMatchObject({ ok: true });
      const other = await addProject();
      expect(await update(other, { leadMemberId: memberId })).toEqual(refused('member_inactive'));
    });
  });

  describe('closing', () => {
    it('asks first when a deliverable is unfinished', async () => {
      const project = await addProject();
      await done(deliverable(project.id));
      expect(await close(project)).toEqual(asksFor(1, 0));
      expect((await projectNow(project.id)).status).toBe('berjalan');
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-31T17:00:00.000Z') });
      expect(await done(close(project, items(1, 0)))).toMatchObject({ status: 'selesai', closedOn: '2027-02-01', cancelReason: null, revision: 2 });
      expect(await auditOf('project.close')).toMatchObject([{ entityId: project.id }]);
    });

    it('asks for a milestone that has to be finished before it is billed, not for one with a date', async () => {
      const project = await addProject();
      await done(milestone(project.id, { billWhen: 'tanggal', dueOn: '2027-01-08', title: 'Uang muka' }));
      const last = await done(milestone(project.id));
      expect(await close(project)).toEqual(asksFor(0, 1));
      await done(complete(project.id, last.id));
      expect(await close(project)).toMatchObject({ ok: true });
    });

    it('asks again when something else is unfinished than what was confirmed', async () => {
      const project = await addProject();
      const item = await done(deliverable(project.id));
      expect(await close(project)).toEqual(asksFor(1, 0));
      // A colleague adds something to bill while the question is on the screen.
      await done(milestone(project.id, { amount: 50_000_000 }));
      expect(await close(project, items(1, 0))).toEqual(asksFor(1, 1));
      expect(await close(project, items(0, 1))).toEqual(asksFor(1, 1));
      expect((await projectNow(project.id)).status).toBe('berjalan');
      await done(deliverable(project.id, { id: item.id, expectedRevision: 1, status: 'selesai' }));
      expect(await close(project, items(1, 1))).toEqual(asksFor(0, 1));
      expect(await close(project, items(0, 1))).toMatchObject({ ok: true });
      // Nothing is left to ask about.
      const finished = await addProject();
      expect(await close(finished, items(2, 0))).toMatchObject({ ok: true });
    });

    it('asks before cancelling when a milestone would never be billed, with or without an amount', async () => {
      for (const amount of [5, null]) {
        const project = await addProject();
        await done(deliverable(project.id));
        await done(milestone(project.id, { amount }));
        expect(await cancel(project)).toEqual(asksFor(1, 1));
        expect(await cancel(project, 'Klien berhenti', items(1, 2))).toEqual(asksFor(1, 1));
        expect(await done(cancel(project, 'Klien berhenti', items(1, 1)))).toMatchObject({ status: 'batal' });
      }
      const dated = await addProject();
      await done(milestone(dated.id, { amount: 5, billWhen: 'tanggal', dueOn: '2027-01-08' }));
      expect(await cancel(dated)).toMatchObject({ ok: true });
    });

    it('refuses to close or cancel what someone else has changed', async () => {
      const project = await addProject();
      await done(update(project, { name: 'Baru' }));
      expect(await close(project)).toEqual(conflictAt(2));
      expect(await cancel(project)).toEqual(conflictAt(2));
      expect(await projectNow(project.id)).toMatchObject({ status: 'berjalan', revision: 2 });
    });

    it('closes at once when all is done, also from a pause', async () => {
      const project = await addProject();
      await done(deliverable(project.id, { status: 'selesai' }));
      expect(await done(close(await done(update(project, { status: 'jeda' }))))).toMatchObject({ status: 'selesai' });
    });

    it('cancels with a reason that only the project holds', async () => {
      const project = await addProject();
      await done(deliverable(project.id));
      expect(await cancel(project, '  ')).toEqual(refused('cancel_reason_required'));
      expect(await done(cancel(project))).toMatchObject({ status: 'batal', closedOn: todayJakarta(), cancelReason: 'Klien berhenti' });
      expect(JSON.stringify(await auditOf('project.cancel'))).not.toContain('Klien berhenti');
    });

    it('locks everything of the project', async () => {
      const all = items(1, 1);
      for (const end of [(project: ProjectRecord) => close(project, all), (project: ProjectRecord) => cancel(project, 'x', all)]) {
        const project = await addProject({ model: 'grow' });
        const item = await done(deliverable(project.id));
        const step = await done(milestone(project.id, { amount: 5 }));
        const [review, folder] = [await done(point(project.id)), await done(link(project.id))];
        const target = (id: string) => ({ projectId: project.id, id, expectedRevision: 1 });
        const ended = await done(end(project));
        const before = await getProject(project.id);
        const attempts = [
          update(ended, { status: 'berjalan' }),
          close(ended, all),
          cancel(ended),
          deliverable(project.id),
          deliverable(project.id, { id: item.id, expectedRevision: 1, status: 'selesai' }),
          milestone(project.id),
          complete(project.id, step.id),
          reopenStep(project.id, step.id, 1),
          point(project.id),
          link(project.id),
          removeDeliverable(target(item.id), state.actor, op()),
          removeMilestone(target(step.id), state.actor, op()),
          removeReviewPoint(target(review.id), state.actor, op()),
          removeProjectLink(target(folder.id), state.actor, op()),
          saveCycle({ projectId: project.id, period: '2027-05', focus: 'Iklan' }, state.actor, op()),
        ];
        for (const attempt of attempts) expect(await attempt).toEqual(refused('project_closed'));
        expect(await getProject(project.id)).toEqual(before);
      }
    });

    it('sees a deliverable that is added at the same moment', async () => {
      const project = await addProject();
      const [added, closed] = await overlap(project.clientId, () => deliverable(project.id), () => close(project));
      expect([added.ok, closed]).toEqual([true, asksFor(1, 0)]);
      const other = await addProject();
      const results = await overlap(other.clientId, () => close(other), () => deliverable(other.id));
      expect(results).toMatchObject([{ ok: true }, refused('project_closed')]);
    });
  });

  describe('reopenProject', () => {
    it('takes a finished project up again, and keeps the day it was closed in the audit', async () => {
      const project = await addProject();
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-31T17:00:00.000Z') });
      const closed = await done(close(project));
      const operationId = op();
      const again = () => reopenProject(closed.id, closed.revision, state.actor, operationId);
      expect(await done(again())).toMatchObject({ status: 'berjalan', closedOn: null, revision: 3 });
      expect(await again()).toMatchObject({ ok: true, replayed: true });
      expect(await auditOf('project.reopen')).toMatchObject([{ entityId: project.id, fields: ['status', 'closedOn:2027-02-01'] }]);
      await done(deliverable(project.id));
    });

    it('is only for a finished project that nobody has changed since', async () => {
      const project = await addProject();
      expect(await reopen(project)).toEqual(refused('project_open'));
      const paused = await done(update(project, { status: 'jeda' }));
      expect(await reopen(paused)).toEqual(refused('project_open'));
      const closed = await done(close(paused));
      expect(await reopen(paused)).toEqual(conflictAt(closed.revision));
      const cancelled = await done(cancel(await addProject()));
      expect(await reopen(cancelled)).toEqual(refused('project_cancelled'));
      expect(await projectNow(cancelled.id)).toEqual(cancelled);
      expect(await reopenProject(crypto.randomUUID(), 1, state.actor, op())).toEqual(NOT_FOUND);
    });

    it('makes an archived client a client again', async () => {
      const closed = await done(close(await addProject()));
      await db().update(clients).set({ stage: 'arsip' });
      await done(reopen(closed));
      expect((await getClient(closed.clientId))!.client.stage).toBe('klien');
    });

    it('never brings back the work of someone who was anonymized', async () => {
      const closed = await done(close(await addProject()));
      const anonymize = (clientId: string) => anonymizeClient(clientId, state.actor, op());
      const first = await overlap<unknown[]>(closed.clientId, () => anonymize(closed.clientId), () => reopen(closed));
      expect(first).toEqual([expect.objectContaining({ ok: true }), refused('client_anonymized')]);
      const other = await done(close(await addProject()));
      const second = await overlap<unknown[]>(other.clientId, () => reopen(other), () => anonymize(other.clientId));
      expect(second).toEqual([expect.objectContaining({ ok: true }), refused('has_active_work')]);
    });
  });

  describe('removing', () => {
    const removals = {
      deliverable: { add: deliverable, remove: removeDeliverable, table: projectDeliverables },
      milestone: { add: milestone, remove: removeMilestone, table: projectMilestones },
      review_point: { add: point, remove: removeReviewPoint, table: projectReviewPoints },
      project_link: { add: link, remove: removeProjectLink, table: projectLinks },
    };

    it.each(Object.entries(removals))('takes away a %s that was added by hand, with what it was typed from', async (entity, kind) => {
      const { id: projectId } = await addProject();
      const { id } = (await done(kind.add(projectId) as ReturnType<typeof deliverable>));
      await done(kind.add(projectId, { id, expectedRevision: 1 }) as ReturnType<typeof deliverable>);
      const target = { projectId, id, expectedRevision: 2 };
      const attempt = (more: Partial<typeof target>, operationId = op()) =>
        kind.remove({ ...target, ...more }, state.actor, operationId);
      expect(await attempt({ expectedRevision: 1 })).toEqual(conflictAt(2));
      expect(await attempt({ projectId: (await addProject()).id })).toEqual(NOT_FOUND);
      expect(await attempt({ id: 'x' })).toEqual(NOT_FOUND);
      const operationId = op();
      expect(await attempt({}, operationId)).toEqual({ ok: true, replayed: false, value: { id } });
      expect(await attempt({}, operationId)).toEqual({ ok: true, replayed: true, value: { id } });
      expect(await attempt({})).toEqual(NOT_FOUND);
      expect(await db().select().from(kind.table)).toEqual([]);
      expect(await auditOf(`${entity}.remove`)).toMatchObject([{ entityId: id, fields: [] }]);
      const operations = await db().select().from(businessOperations).where(eq(businessOperations.entityId, id));
      expect(operations.map(({ kind: name, inputHash }) => [name, inputHash === 'anonymized']).sort()).toEqual(
        [[`${entity}.remove`, false], [`${entity}.save`, true], [`${entity}.save`, true]].sort(),
      );
    });

    it('never touches what the client approved, a step without an amount included', async () => {
      const draft = readyDraft();
      draft.milestones.push({ id: randomUuid(), title: 'Tanpa termin', dueOn: null });
      const { project } = await approve(draft);
      const { deliverables, milestones } = (await getProject(project.id))!;
      expect(milestones.items).toHaveLength(3);
      const before = await getProject(project.id);
      for (const { id } of milestones.items) {
        const target = { projectId: project.id, id, expectedRevision: 1 };
        expect(await removeMilestone(target, state.actor, op())).toEqual(refused('item_from_proposal'));
      }
      const target = { projectId: project.id, id: deliverables.items[0]!.id, expectedRevision: 1 };
      expect(await removeDeliverable(target, state.actor, op())).toEqual(refused('item_from_proposal'));
      expect(await getProject(project.id)).toEqual(before);
    });

    it('never touches what a client was asked about, also when that link is over', async () => {
      const project = await addProject();
      const item = await done(deliverable(project.id));
      const review = await done(point(project.id));
      const { linkId } = await db().transaction((tx) =>
        createReviewLink(tx, {
          kind: 'deliverable',
          targetId: item.id,
          clientId: project.clientId,
          locale: 'id',
          snapshot: {},
          expiresAt: new Date(Date.now() + 60_000),
          actor: state.actor,
        }),
      );
      await state.sql`UPDATE review_links SET revoked_at = now(), revoke_reason = 'manual'`;
      await db().update(projectReviewPoints).set({ reviewLinkId: linkId });
      const target = (id: string) => ({ projectId: project.id, id, expectedRevision: 1 });
      expect(await removeDeliverable(target(item.id), state.actor, op())).toEqual(refused('item_seen_by_client'));
      expect(await removeReviewPoint(target(review.id), state.actor, op())).toEqual(refused('item_seen_by_client'));
    });

    it('takes a finished milestone only after it was opened again', async () => {
      const { id: projectId } = await addProject();
      const { id } = await done(milestone(projectId, { amount: 5 }));
      await done(complete(projectId, id));
      const remove = (expectedRevision: number) => removeMilestone({ projectId, id, expectedRevision }, state.actor, op());
      expect(await remove(2)).toEqual(refused('milestone_locked'));
      await done(reopenStep(projectId, id, 2));
      expect(await remove(3)).toMatchObject({ ok: true });
    });
  });

  describe('deliverables', () => {
    it('are for a unit of the project', async () => {
      const project = await addProject({ units: ['creative', 'growth'] });
      expect(await deliverable(project.id, { unit: 'social' })).toEqual(refused('unit_not_in_project'));
      const item = await done(deliverable(project.id, { unit: 'growth' }));
      expect(await deliverable(project.id, { id: item.id, expectedRevision: 1, unit: 'social' })).toEqual(refused('unit_not_in_project'));
    });

    it('come last unless a place is given, and keep what is left out', async () => {
      const { id } = await addProject();
      const first = await done(deliverable(id, { linkUrl: 'https://contoh.test/logo', dueOn: '2027-01-20' }));
      const second = await done(deliverable(id, { title: 'Panduan' }));
      expect([first.sort, second.sort]).toEqual([0, 1]);
      const saved = await done(deliverable(id, { id: first.id, expectedRevision: 1, status: 'dikerjakan', dueOn: null }));
      expect(saved).toMatchObject({ status: 'dikerjakan', dueOn: null, linkUrl: 'https://contoh.test/logo', sort: 0, revision: 2 });
      expect(await auditOf('deliverable.update')).toMatchObject([{ entityId: first.id, fields: ['status', 'dueOn'] }]);
      expect(await deliverable(id, { id: first.id, expectedRevision: 1 })).toEqual(conflictAt(2));
      expect((await projectNow(id)).revision).toBe(1);
    });

    it('belong to the project they are saved in', async () => {
      const [one, two] = [await addProject(), await addProject()];
      const item = await done(deliverable(one.id));
      expect(await deliverable(two.id, { id: item.id, expectedRevision: 1 })).toEqual(NOT_FOUND);
      expect(await deliverable(one.id, { id: crypto.randomUUID(), expectedRevision: 1 })).toEqual(NOT_FOUND);
      expect(await deliverable(one.id, { id: 'x', expectedRevision: 1 })).toEqual(NOT_FOUND);
      expect(await deliverable(crypto.randomUUID())).toEqual(NOT_FOUND);
      const step = await done(milestone(one.id));
      expect(await complete(two.id, step.id)).toEqual(NOT_FOUND);
    });

    it('go to active people only, but stay with someone who stopped', async () => {
      const { id } = await addProject();
      const memberId = await addMember();
      const item = await done(deliverable(id, { assigneeId: memberId.toUpperCase() }));
      await db().update(teamMembers).set({ status: 'nonaktif' });
      expect(await deliverable(id, { assigneeId: memberId })).toEqual(refused('member_inactive'));
      expect(await deliverable(id, { assigneeId: crypto.randomUUID() })).toEqual(refused('member_not_found'));
      await done(deliverable(id, { id: item.id, expectedRevision: 1, assigneeId: memberId, title: 'Logo baru' }));
      expect((await getProject(id))!.deliverables.items).toMatchObject([
        { assigneeId: memberId, assigneeName: 'Rina Contoh', assigneeStatus: 'nonaktif' },
      ]);
    });

    it('get the status review only by asking the client, and can be finished or taken up again', async () => {
      const { id } = await addProject();
      const item = await done(deliverable(id));
      const set = (status: 'review' | 'selesai' | 'dikerjakan', expectedRevision: number) =>
        deliverable(id, { id: item.id, expectedRevision, status });
      expect(await deliverable(id, { status: 'review' })).toEqual(refused('review_needs_request'));
      expect(await set('review', 1)).toEqual(refused('review_needs_request'));
      await db().update(projectDeliverables).set({ status: 'review' });
      await done(set('review', 1));
      await done(set('selesai', 2));
      await done(set('dikerjakan', 3));
    });
  });

  describe('milestones', () => {
    it('keep the stored amount when it was not sent, and clear it with null', async () => {
      const { id } = await addProject();
      const { id: milestoneId } = await done(milestone(id, { amount: 7_654_321 }));
      const save = (expectedRevision: number, more: object) => done(milestone(id, { id: milestoneId, expectedRevision, ...more }));
      expect(await save(1, { title: 'Tayang lagi' })).toMatchObject({ title: 'Tayang lagi', amount: 7_654_321 });
      expect(await save(2, { amount: 5 })).toMatchObject({ amount: 5 });
      expect(await save(3, { amount: null })).toMatchObject({ amount: null });
      expect((await auditOf('milestone.update')).map(({ fields }) => fields)).toEqual([['title'], ['title', 'amount'], ['amount']]);
    });

    it('need a date when they are billed by date', async () => {
      const { id } = await addProject();
      expect(await milestone(id, { billWhen: 'tanggal' })).toEqual(refused('milestone_date_required'));
      const saved = await done(milestone(id, { billWhen: 'tanggal', dueOn: '2027-01-20' }));
      expect(await milestone(id, { id: saved.id, expectedRevision: 1, dueOn: null })).toEqual(refused('milestone_date_required'));
      await done(milestone(id, { id: saved.id, expectedRevision: 1, dueOn: null, billWhen: 'selesai' }));
    });

    it('are finished once, on the day it is in Jakarta', async () => {
      const { id } = await addProject();
      const { id: milestoneId } = await done(milestone(id, { amount: 5 }));
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-31T17:00:00.000Z') });
      const operationId = op();
      const finish = () => completeMilestone({ projectId: id, id: milestoneId, expectedRevision: 1 }, state.actor, operationId);
      expect(await done(finish())).toMatchObject({ status: 'selesai', completedOn: '2027-02-01', revision: 2 });
      vi.setSystemTime(new Date('2027-02-03T00:00:00.000Z'));
      expect(await finish()).toMatchObject({ ok: true, replayed: true, value: { completedOn: '2027-02-01' } });
      expect(await complete(id, milestoneId, 1)).toEqual(conflictAt(2));
      expect(await complete(id, milestoneId, 2)).toEqual(refused('milestone_completed'));
    });

    it('can be opened again', async () => {
      const { id } = await addProject();
      const { id: milestoneId } = await done(milestone(id, { amount: 5 }));
      expect(await reopenStep(id, milestoneId, 1)).toEqual(refused('milestone_open'));
      await done(complete(id, milestoneId));
      expect(await reopenStep(id, milestoneId, 1)).toEqual(conflictAt(2));
      expect(await reopenStep((await addProject()).id, milestoneId, 2)).toEqual(NOT_FOUND);
      expect(await done(reopenStep(id, milestoneId, 2))).toMatchObject({ status: 'belum', completedOn: null, amount: 5, revision: 3 });
      expect(await auditOf('milestone.reopen')).toMatchObject([{ entityId: milestoneId, fields: ['status', 'completedOn'] }]);
      await done(complete(id, milestoneId, 3));
    });

    it('stay as they were finished, except for their place', async () => {
      const { id } = await addProject();
      const saved = await done(milestone(id, { amount: 5, dueOn: '2027-01-20' }));
      await done(complete(id, saved.id));
      const save = (more: object, expectedRevision = 2) => milestone(id, { id: saved.id, expectedRevision, ...more });
      for (const change of [{ amount: 1 }, { amount: null }, { billWhen: 'tanggal' }, { dueOn: '2099-01-01' }, { dueOn: null }, { title: 'Lain' }]) {
        expect(await save(change)).toEqual(refused('milestone_locked'));
      }
      expect(await done(save({ amount: 5, dueOn: '2027-01-20', billWhen: 'selesai', sort: 3 }))).toMatchObject({ sort: 3, status: 'selesai' });
      await done(reopenStep(id, saved.id, 3));
      await done(save({ amount: 1 }, 4));
    });

    it('let only someone who sees amounts decide when money is asked for', async () => {
      const { id } = await addProject();
      const without = (more: object) => milestone(id, more, false);
      for (const more of [{ amount: 5 }, { amount: null }, { billWhen: 'tanggal', dueOn: '2027-01-20' }]) {
        expect(await without(more)).toEqual(refused('finance_required'));
      }
      const planned = await done(without({ billWhen: 'selesai', dueOn: '2027-01-20' }));
      await done(without({ id: planned.id, expectedRevision: 1, dueOn: '2027-01-21' }));

      // The same answer with and without an amount.
      const answers = [];
      for (const amount of [7_654_321, null]) {
        const dated = await done(milestone(id, { amount, billWhen: 'tanggal', dueOn: '2027-01-20' }));
        const change = (more: object, expectedRevision = 1) => without({ id: dated.id, expectedRevision, ...more });
        answers.push([await change({ dueOn: '2027-02-20' }), await change({ billWhen: 'selesai' }), await change({ dueOn: null })]);
        // What the form sends back unchanged is no change.
        await done(change({ title: 'Uang muka', billWhen: 'tanggal', dueOn: '2027-01-20' }));
        expect(await done(milestone(id, { id: dated.id, expectedRevision: 2, dueOn: '2027-02-20' }))).toMatchObject({ amount });
      }
      expect(answers[0]).toEqual(Array(3).fill(refused('finance_required')));
      expect(answers[1]).toEqual(answers[0]);
    });
  });

  it('saves review points and links', async () => {
    const { id } = await addProject();
    const saved = await done(point(id));
    const doneOn = todayJakarta();
    expect(await done(point(id, { id: saved.id, expectedRevision: 1, doneOn }))).toMatchObject({ doneOn, reviewLinkId: null, revision: 2 });
    expect(await point(id, { id: saved.id, expectedRevision: 1 })).toEqual(conflictAt(2));
    expect(await point(id, { doneOn: '2099-01-01' })).toEqual(refused('date_in_future'));
    const first = await done(link(id));
    await done(link(id, { id: first.id, expectedRevision: 1, label: 'Desain' }));
    expect(await link(id, { id: first.id, expectedRevision: 1 })).toEqual(conflictAt(2));
    expect((await getProject(id))!.links.items).toMatchObject([{ id: first.id, label: 'Desain', url: 'https://contoh.test/a' }]);
  });

  it('has one cycle a month, and none for Seed', async () => {
    const seed = await addProject();
    const save = (projectId: string, more: object = {}) =>
      saveCycle({ projectId, period: '2027-02', focus: 'Iklan', ...more }, state.actor, op());
    expect(await save(seed.id)).toEqual(refused('cycles_unavailable'));
    const { id } = await addProject({ model: 'grow' });
    const february = await done(save(id));
    expect(await save(id)).toEqual(refused('cycle_exists'));
    expect(await save(id, { id: february.id, expectedRevision: 1, period: '2027-01' })).toEqual(refused('cycle_exists'));
    await done(save(id, { id: february.id, expectedRevision: 1, status: 'selesai', summary: 'Naik' }));
    expect((await getProject(id))!.cycles.items).toMatchObject([
      { period: '2027-02', status: 'selesai', summary: 'Naik', revision: 2 },
      { period: '2027-01' },
    ]);
    const scale = await addProject({ model: 'scale' });
    expect(await save(scale.id)).toMatchObject({ ok: true });
  });

  describe('listProjectBoard', () => {
    it('shows what runs or is paused, the nearest date first, with counts and the latest month', async () => {
      const memberId = await addMember();
      const late = await addProject({ name: 'Terlambat', dueOn: '2027-01-09' });
      const undated = await addProject({ name: 'Tanpa tenggat', model: 'grow', units: ['growth'], leadMemberId: memberId });
      const soon = await addProject({ name: 'Segera', dueOn: '2027-01-20', clientId: late.clientId });
      await done(update(soon, { status: 'jeda' }));
      const ended = await addProject({ name: 'Tutup' });
      await done(close(ended));
      const cancelled = await addProject({ name: 'Batal' });
      await done(cancel(cancelled));
      await done(deliverable(late.id));
      await done(deliverable(late.id, { status: 'selesai' }));
      await done(saveCycle({ projectId: undated.id, period: '2027-02', focus: 'Iklan' }, state.actor, op()));

      const { items, limitReached } = await listProjectBoard();
      expect(items.map(({ name }) => name)).toEqual(['Terlambat', 'Segera', 'Tanpa tenggat']);
      expect(limitReached).toBe(false);
      expect(items[0]).toEqual({
        id: late.id,
        clientId: late.clientId,
        clientName: 'PT Contoh Satu',
        name: 'Terlambat',
        model: 'seed',
        units: ['creative'],
        stage: 'discover',
        status: 'berjalan',
        leadMemberId: null,
        leadMemberName: null,
        startOn: '2027-01-08',
        dueOn: '2027-01-09',
        closedOn: null,
        revision: 1,
        deliverables: { done: 1, total: 2 },
        latestPeriod: null,
      });
      expect(items[1]).toMatchObject({ status: 'jeda' });
      expect(items[2]).toMatchObject({ latestPeriod: '2027-02', leadMemberName: 'Rina Contoh', deliverables: { done: 0, total: 0 } });

      const names = async (filter: Parameters<typeof listProjectBoard>[0]) =>
        (await listProjectBoard(filter)).items.map(({ name }) => name);
      expect(await names({ status: 'selesai' })).toEqual(['Tutup']);
      expect((await names({ status: ['selesai', 'batal'] })).sort()).toEqual(['Batal', 'Tutup']);
      expect(await names({ unit: 'growth' })).toEqual(['Tanpa tenggat']);
      expect(await names({ leadMemberId: memberId })).toEqual(['Tanpa tenggat']);
      expect(await names({ leadMemberId: 'x' })).toEqual([]);
    });

    it('finds text in the names of the project and the client, and nowhere else', async () => {
      const { id: clientId } = await addClient({ name: 'CV Contoh Dua', notes: 'Rahasia' });
      await addContact(clientId, { name: 'Sari Rahasia', email: 'sari@rahasia.test', whatsappDigits: '6281398765432' });
      await addProject({ clientId, name: 'Kampanye 50%', notes: 'Rahasia' });
      await addProject({ name: 'Website baru' });
      const found = async (q: string) => (await listProjectBoard({ q })).items.map(({ name }) => name);
      expect(await found('kampanye')).toEqual(['Kampanye 50%']);
      expect(await found(' contoh dua ')).toEqual(['Kampanye 50%']);
      expect(await found('contoh')).toHaveLength(2);
      expect(await found('')).toHaveLength(2);
      expect(await found('50%')).toEqual(['Kampanye 50%']);
      for (const q of ['rahasia', 'sari@rahasia.test', '0813', '6281398765432', '_ebsite']) expect(await found(q), q).toEqual([]);
    });

    it('reads any number of projects with one query, up to its limit', async () => {
      const { id: clientId } = await addClient();
      await db()
        .insert(clientProjects)
        .values(
          Array.from({ length: LIST_LIMIT + 1 }, (_, n) => ({
            clientId,
            name: `Proyek ${n}`,
            model: 'seed' as const,
            units: [],
            stage: 'discover' as const,
            startOn: '2027-01-08',
          })),
        );
      const session = Object.getPrototypeOf((db() as unknown as { _: { session: object } })._.session);
      const queries = vi.spyOn(session, 'prepareQuery');
      const { items, limitReached } = await listProjectBoard();
      expect(queries).toHaveBeenCalledTimes(1);
      queries.mockRestore();
      expect([items.length, limitReached]).toEqual([LIST_LIMIT, true]);
    });
  });

  describe('the client of a project', () => {
    it('stays a client when its won lead is opened again', async () => {
      const lead = await addLead();
      const won = await done(updateLead(lead.id, { stage: 'menang' }, 1, state.actor, op()));
      await addProject({ clientId: lead.clientId });
      await done(updateLead(lead.id, { stage: 'dihubungi' }, won.revision, state.actor, op()));
      expect((await getClient(lead.clientId))!.client.stage).toBe('klien');
    });

    it('is no quiet prospect, also when it was archived and the project is over', async () => {
      const project = await addProject();
      await done(cancel(project));
      await db().update(clients).set({ stage: 'arsip', lastActivityOn: '2020-01-01' });
      expect((await listClients({ inactiveSince: '2026-01-01' })).items).toEqual([]);
      expect(await anonymizeClient(project.clientId, state.actor, op(), { inactiveSince: '2026-01-01' })).toEqual(refused('not_inactive'));
    });

    it('is no quiet prospect when someone made it a prospect again', async () => {
      const project = await done(close(await addProject()));
      await db().update(clients).set({ stage: 'prospek', lastActivityOn: '2020-01-01' });
      expect((await listClients({ inactiveSince: '2026-01-01' })).items).toEqual([]);
      expect(await anonymizeClient(project.clientId, state.actor, op(), { inactiveSince: '2026-01-01' })).toEqual(refused('not_inactive'));
      expect(await anonymizeClient(project.clientId, state.actor, op())).toMatchObject({ ok: true });
    });

    it('cannot be anonymized while a project runs or is paused', async () => {
      const project = await addProject();
      const anonymize = () => anonymizeClient(project.clientId, state.actor, op());
      expect(await anonymize()).toEqual(refused('has_active_work'));
      const paused = await done(update(project, { status: 'jeda' }));
      expect(await anonymize()).toEqual(refused('has_active_work'));
      expect((await getClient(project.clientId))!.client.anonymizedAt).toBeNull();
      await done(close(paused));
      expect(await anonymize()).toMatchObject({ ok: true });
    });

    it('waits for a change of its project, and the other way around, without a deadlock', async () => {
      const project = await done(close(await addProject()));
      const { clientId } = project;
      const anonymize = () => anonymizeClient(clientId, state.actor, op());
      const results = await overlap(clientId, anonymize, () => update(project, { name: 'Baru' }), () => deliverable(project.id));
      expect(results).toEqual([
        { ok: true, replayed: false, value: { clientId } },
        refused('client_anonymized'),
        refused('client_anonymized'),
      ]);
      const other = await addProject();
      const [added, refusedNow] = await overlap(other.clientId, () => deliverable(other.id), () =>
        anonymizeClient(other.clientId, state.actor, op()),
      );
      expect([added.ok, refusedNow]).toEqual([true, refused('has_active_work')]);
    });

    it('loses its texts and keeps its amounts, dates and work', async () => {
      const draft = readyDraft({ model: 'grow' });
      draft.milestones.push({ id: randomUuid(), title: 'Tanpa termin', dueOn: null });
      const { project, lead } = await approve(draft);
      const { id } = project;
      const named = await done(update(project, { name: 'Website Budi', notes: 'Telepon Budi' }));
      const detail = (await getProject(id))!;
      const item = detail.deliverables.items[0]!;
      await done(
        deliverable(id, { id: item.id, title: item.title, unit: item.unit, expectedRevision: 1, linkUrl: 'https://contoh.test/budi' }),
      );
      await db().update(projectDeliverables).set({ clientNote: 'Kata Budi' }).where(eq(projectDeliverables.id, item.id));
      await done(saveProjectLink({ projectId: id, label: 'Folder Budi', url: 'https://contoh.test/budi' }, state.actor, op()));
      await done(point(id, { title: 'Rapat dengan Budi' }));
      await done(deliverable(id, { title: 'Foto Budi' }));
      const added = await done(milestone(id, { title: 'Budi setuju', amount: 5, dueOn: '2027-01-20' }));
      const cycle = detail.cycles.items[0]!;
      await done(
        saveCycle(
          { projectId: id, id: cycle.id, expectedRevision: 1, period: cycle.period, focus: 'Toko Budi', summary: 'Budi senang' },
          state.actor,
          op(),
        ),
      );
      const open = items(detail.deliverables.items.length + 1, 3);
      await done(cancel(named, 'Budi pindah', open));
      const milestones = await milestoneRows(id);
      await done(anonymizeClient(lead.clientId, state.actor, op()));

      const after = (await getProject(id))!;
      expect(after.project).toMatchObject({
        name: 'Deleted project',
        notes: null,
        cancelReason: 'Deleted',
        status: 'batal',
        startOn: project.startOn,
        proposalVersionId: project.proposalVersionId,
      });
      expect(after.links.items).toEqual([]);
      const titles = detail.deliverables.items.map(({ title }) => title);
      expect(after.deliverables.items.map(({ title }) => title)).toEqual([...titles, 'Deleted deliverable']);
      expect(after.deliverables.items[0]).toMatchObject({ title: item.title, linkUrl: null, clientNote: null });
      expect(after.reviewPoints.items).toMatchObject([{ title: 'Deleted review point', plannedOn: '2027-01-20' }]);
      // What was approved stays to the letter, and of the added one everything but its title.
      const cleared = { title: 'Deleted milestone', revision: 2, updatedAt: expect.any(Date) };
      expect(await milestoneRows(id)).toEqual(milestones.map((row) => (row.id === added.id ? { ...row, ...cleared } : row)));
      expect(after.cycles.items).toMatchObject([{ period: cycle.period, focus: '', summary: null }]);
      const { proposal, clientName, ...rest } = after;
      expect([proposal, clientName]).toEqual([expect.anything(), 'Deleted client']);
      expect(JSON.stringify([rest, await db().select().from(projectCycles)])).not.toMatch(/budi/i);
      const operations = await db().select().from(businessOperations);
      const uncleared = operations.filter(({ inputHash }) => inputHash !== 'anonymized').map(({ kind }) => kind);
      expect(uncleared).toEqual(['client.anonymize']);
      expect((await listProjectBoard({ status: 'batal' })).items).toEqual([]);
      for (const attempt of [update(after.project, { name: 'Baru' }), deliverable(id)]) {
        expect(await attempt).toEqual(refused('client_anonymized'));
      }
      expect(await db().select().from(proposalVersions)).toHaveLength(1);
    });
  });
});
