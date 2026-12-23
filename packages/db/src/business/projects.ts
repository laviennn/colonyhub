import { and, arrayContains, asc, count, desc, eq, inArray, isNull, max, ne, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import {
  CLOSED_PROJECT_STATUSES,
  initialStage,
  OPEN_PROJECT_STATUSES,
  PROJECT_MESSAGES,
  projectCardOrder,
  todayJakarta,
  type CycleInput,
  type DeliverableInput,
  type IsoDate,
  type MilestoneInput,
  type ProjectCard,
  type ProjectInput,
  type ProjectLinkInput,
  type ProjectPatch,
  type ProjectRefusalCode,
  type ProjectStatus,
  type ReviewPointInput,
  type TeamStatus,
  type UnitSlug,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import {
  changedFields,
  conflict,
  invalid,
  lockEditableClient,
  NOT_FOUND,
  recordClientActivity,
  storedId,
  type ClientRecord,
} from './client-lock';
import { setClientStage } from './leads';
import { isUsableFilter, LIST_LIMIT, limitedList, type LimitedList } from './lists';
import { firstPeriod, planProject, type ProjectPlan } from './project-plan';
import {
  getBusinessDb,
  runMutation,
  writeAudit,
  type Actor,
  type BusinessTx,
  type MutationFailure,
  type MutationResult,
} from './runtime';
import {
  clientProjects,
  clients,
  leads,
  projectCycles,
  projectDeliverables,
  projectLinks,
  projectMilestones,
  projectReviewPoints,
  proposals,
  proposalVersions,
  teamMembers,
} from './schema';

/*
 * Projects of clients. A milestone has an `amount`: a route or a page passes what it gives away through
 * `moneyView` (money-access.ts).
 */

export type ProjectRecord = typeof clientProjects.$inferSelect;
export type DeliverableRecord = typeof projectDeliverables.$inferSelect;
export type MilestoneRecord = typeof projectMilestones.$inferSelect;
export type ReviewPointRecord = typeof projectReviewPoints.$inferSelect;
export type ProjectLinkRecord = typeof projectLinks.$inferSelect;
export type CycleRecord = typeof projectCycles.$inferSelect;

export type ProjectDetail = {
  project: ProjectRecord;
  clientName: string;
  leadMemberName: string | null;
  /** The approved proposal it was made from. */
  proposal: { id: string; number: string; versionNo: number } | null;
  /** Someone with the status `nonaktif` still has it, and it has to go to another person. */
  deliverables: LimitedList<DeliverableRecord & { assigneeName: string | null; assigneeStatus: TeamStatus | null }>;
  milestones: LimitedList<MilestoneRecord>;
  reviewPoints: LimitedList<ReviewPointRecord>;
  links: LimitedList<ProjectLinkRecord>;
  /** The newest month first. */
  cycles: LimitedList<CycleRecord>;
};

const refusal = (code: ProjectRefusalCode) => invalid(code, PROJECT_MESSAGES[code]);
const isClosed = ({ status }: ProjectRecord) => (CLOSED_PROJECT_STATUSES as readonly ProjectStatus[]).includes(status);

/* ---------------------------------------------------------------- reading */

/**
 * The cards of the board, in one query. Without `status` these are the projects that run or are paused,
 * the nearest date first. Projects that are over come the latest first.
 */
export async function listProjectBoard(
  filter: { unit?: UnitSlug; leadMemberId?: string; status?: ProjectStatus | readonly ProjectStatus[] } = {},
): Promise<LimitedList<ProjectCard>> {
  const { unit, leadMemberId, status = OPEN_PROJECT_STATUSES } = filter;
  if (!isUsableFilter({ ids: [leadMemberId] })) return limitedList<ProjectCard>([]);
  const statuses = typeof status === 'string' ? [status] : [...status];
  const areOver = statuses.every((each) => each === 'selesai' || each === 'batal');
  const deliverablesOf = sql`from ${projectDeliverables} where ${projectDeliverables.projectId} = ${clientProjects.id}`;
  const rows = await getBusinessDb()
    .select({
      id: clientProjects.id,
      clientId: clientProjects.clientId,
      clientName: clients.name,
      name: clientProjects.name,
      model: clientProjects.model,
      units: clientProjects.units,
      stage: clientProjects.stage,
      status: clientProjects.status,
      leadMemberId: clientProjects.leadMemberId,
      leadMemberName: teamMembers.name,
      startOn: clientProjects.startOn,
      dueOn: clientProjects.dueOn,
      closedOn: clientProjects.closedOn,
      revision: clientProjects.revision,
      total: sql<number>`(select count(*)::int ${deliverablesOf})`,
      done: sql<number>`(select count(*)::int ${deliverablesOf} and ${projectDeliverables.status} = 'selesai')`,
      latestPeriod: sql<string | null>`(
        select max(${projectCycles.period}) from ${projectCycles} where ${projectCycles.projectId} = ${clientProjects.id}
      )`,
    })
    .from(clientProjects)
    .innerJoin(clients, eq(clients.id, clientProjects.clientId))
    .leftJoin(teamMembers, eq(teamMembers.id, clientProjects.leadMemberId))
    .where(
      and(
        isNull(clients.anonymizedAt),
        inArray(clientProjects.status, statuses),
        unit ? arrayContains(clientProjects.units, [unit]) : undefined,
        leadMemberId ? eq(clientProjects.leadMemberId, leadMemberId) : undefined,
      ),
    )
    .orderBy(areOver ? desc(clientProjects.closedOn) : asc(clientProjects.dueOn), asc(clientProjects.name), asc(clientProjects.id))
    .limit(LIST_LIMIT + 1);
  const { items, limitReached } = limitedList(
    rows.map(({ done, total, ...card }): ProjectCard => ({ ...card, deliverables: { done, total } })),
  );
  return { items: areOver ? items : items.sort(projectCardOrder), limitReached };
}

export async function getProject(id: string): Promise<ProjectDetail | null> {
  if (!isUuid(id)) return null;
  const db = getBusinessDb();
  const most = LIST_LIMIT + 1;
  const [[found], deliverables, milestones, reviewPoints, links, cycles] = await Promise.all([
    db
      .select({
        project: clientProjects,
        clientName: clients.name,
        leadMemberName: teamMembers.name,
        proposalId: proposals.id,
        number: proposals.number,
        versionNo: proposalVersions.versionNo,
      })
      .from(clientProjects)
      .innerJoin(clients, eq(clients.id, clientProjects.clientId))
      .leftJoin(teamMembers, eq(teamMembers.id, clientProjects.leadMemberId))
      .leftJoin(proposalVersions, eq(proposalVersions.id, clientProjects.proposalVersionId))
      .leftJoin(proposals, eq(proposals.id, proposalVersions.proposalId))
      .where(eq(clientProjects.id, id)),
    db
      .select({ row: projectDeliverables, assigneeName: teamMembers.name, assigneeStatus: teamMembers.status })
      .from(projectDeliverables)
      .leftJoin(teamMembers, eq(teamMembers.id, projectDeliverables.assigneeId))
      .where(eq(projectDeliverables.projectId, id))
      .orderBy(asc(projectDeliverables.sort), asc(projectDeliverables.createdAt), asc(projectDeliverables.id))
      .limit(most),
    db
      .select()
      .from(projectMilestones)
      .where(eq(projectMilestones.projectId, id))
      .orderBy(asc(projectMilestones.sort), asc(projectMilestones.createdAt), asc(projectMilestones.id))
      .limit(most),
    db
      .select()
      .from(projectReviewPoints)
      .where(eq(projectReviewPoints.projectId, id))
      .orderBy(asc(projectReviewPoints.plannedOn), asc(projectReviewPoints.createdAt), asc(projectReviewPoints.id))
      .limit(most),
    db
      .select()
      .from(projectLinks)
      .where(eq(projectLinks.projectId, id))
      .orderBy(asc(projectLinks.createdAt), asc(projectLinks.id))
      .limit(most),
    db.select().from(projectCycles).where(eq(projectCycles.projectId, id)).orderBy(desc(projectCycles.period)).limit(most),
  ]);
  if (!found) return null;
  const { project, clientName, leadMemberName, proposalId, number, versionNo } = found;
  return {
    project,
    clientName,
    leadMemberName,
    proposal: proposalId !== null && number !== null && versionNo !== null ? { id: proposalId, number, versionNo } : null,
    deliverables: limitedList(deliverables.map(({ row, ...assignee }) => ({ ...row, ...assignee }))),
    milestones: limitedList(milestones),
    reviewPoints: limitedList(reviewPoints),
    links: limitedList(links),
    cycles: limitedList(cycles),
  };
}

/* ---------------------------------------------------------------- locking */

async function findProject(tx: Pick<BusinessTx, 'select'>, id: string): Promise<ProjectRecord | null> {
  const [project] = await tx.select().from(clientProjects).where(eq(clientProjects.id, id));
  return project ?? null;
}

/**
 * The project, locked after its client. Refuses one that is over, because closing and cancelling are
 * final. A project never moves to another client.
 */
export async function lockOpenProject(
  tx: BusinessTx,
  id: string,
): Promise<{ client: ClientRecord; project: ProjectRecord } | MutationFailure> {
  const found = isUuid(id) ? await findProject(tx, id) : null;
  if (!found) return NOT_FOUND;
  const client = await lockEditableClient(tx, found.clientId);
  if ('ok' in client) return client;
  const [project] = await tx.select().from(clientProjects).where(eq(clientProjects.id, found.id)).for('no key update');
  if (!project) return NOT_FOUND;
  return isClosed(project) ? refusal('project_closed') : { client, project };
}

/**
 * Null when this person can get work. Whoever has it already keeps it, so that needs no check. The lock
 * makes a deactivation that happens now wait, and the other way around.
 */
async function refuseMember(tx: BusinessTx, memberId: string): Promise<MutationFailure | null> {
  const [member] = isUuid(memberId)
    ? await tx.select({ status: teamMembers.status }).from(teamMembers).where(eq(teamMembers.id, memberId)).for('share')
    : [];
  if (!member) return refusal('member_not_found');
  return member.status === 'aktif' ? null : refusal('member_inactive');
}

/* ---------------------------------------------------------------- project */

/** Stores a project with what it starts with. The caller holds the client. */
async function insertProject(
  tx: BusinessTx,
  values: typeof clientProjects.$inferInsert,
  { deliverables, milestones, period }: ProjectPlan,
  actor: Actor,
): Promise<string> {
  const [created] = await tx.insert(clientProjects).values(values).returning({ id: clientProjects.id });
  const projectId = created!.id;
  if (deliverables.length > 0) {
    await tx.insert(projectDeliverables).values(deliverables.map((row) => ({ ...row, projectId })));
  }
  if (milestones.length > 0) await tx.insert(projectMilestones).values(milestones.map((row) => ({ ...row, projectId })));
  // Nobody has decided on the focus yet.
  if (period !== null) await tx.insert(projectCycles).values({ projectId, period, focus: '' });
  await writeAudit(tx, { actor, action: 'project.create', entityType: 'project', entityId: projectId });
  return projectId;
}

/**
 * Makes the project of a proposal that the client approves now, in the same transaction: when this
 * throws, the approval is not stored either. The caller holds the client, the proposal and its lead.
 * It gives the id, also when this version has its project already.
 *
 * Everything comes from the version that was sent, never from the draft. `today` is the day of the
 * approval in Jakarta.
 */
export async function createProjectFromProposal(
  tx: BusinessTx,
  { proposalVersionId, actor, today }: { proposalVersionId: string; actor: Actor; today: IsoDate },
): Promise<string> {
  const [existing] = await tx
    .select({ id: clientProjects.id })
    .from(clientProjects)
    .where(eq(clientProjects.proposalVersionId, proposalVersionId));
  if (existing) return existing.id;
  const [version] = await tx
    .select({ content: proposalVersions.contentJson, clientId: proposals.clientId, leadId: proposals.leadId })
    .from(proposalVersions)
    .innerJoin(proposals, eq(proposals.id, proposalVersions.proposalId))
    .where(eq(proposalVersions.id, proposalVersionId));
  if (!version) throw new Error('There is no such version of a proposal.');
  const { content, clientId, leadId } = version;
  const { title: name, model, units } = content;
  return insertProject(
    tx,
    { clientId, leadId, proposalVersionId, name, model, units, stage: initialStage(model), startOn: today },
    planProject(content, today),
    actor,
  );
}

/** A project without a proposal. It makes the client a client, like an approval does. */
export async function createProject(
  input: ProjectInput,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProjectRecord>> {
  const { name, model, units, startOn, dueOn, notes } = input;
  const leadId = storedId(input.leadId);
  const leadMemberId = storedId(input.leadMemberId);
  return runMutation({
    actor,
    operationId,
    kind: 'project.create',
    input,
    run: async (tx) => {
      const client = await lockEditableClient(tx, input.clientId);
      if ('ok' in client) return client;
      if (dueOn && dueOn < startOn) return refusal('due_before_start');
      if (leadId) {
        const [lead] = await tx
          .select({ id: leads.id })
          .from(leads)
          .where(and(eq(leads.id, leadId), eq(leads.clientId, client.id)));
        if (!lead) return refusal('lead_not_found');
      }
      const refused = leadMemberId ? await refuseMember(tx, leadMemberId) : null;
      if (refused) return refused;
      const entityId = await insertProject(
        tx,
        { clientId: client.id, leadId, leadMemberId, name, model, units, stage: initialStage(model), startOn, dueOn, notes },
        { deliverables: [], milestones: [], period: firstPeriod(model, startOn) },
        actor,
      );
      await recordClientActivity(tx, client.id, todayJakarta());
      await setClientStage(tx, client, 'klien', actor);
      return { entityId };
    },
    load: findProject,
  });
}

/** Any stage can follow any other, because a card can be put in the wrong place. */
export async function updateProject(
  id: string,
  patch: ProjectPatch,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProjectRecord>> {
  const { name, units, stage, status, startOn, dueOn, notes } = patch;
  const leadMemberId = storedId(patch.leadMemberId);
  const values = { name, units, stage, status, leadMemberId, startOn, dueOn, notes };
  return runMutation({
    actor,
    operationId,
    kind: 'project.update',
    input: { id, patch, expectedRevision },
    run: async (tx) => {
      const locked = await lockOpenProject(tx, id);
      if ('ok' in locked) return locked;
      const { project } = locked;
      if (project.revision !== expectedRevision) return conflict(project.revision);
      const due = dueOn === undefined ? project.dueOn : dueOn;
      if (due !== null && due < (startOn ?? project.startOn)) return refusal('due_before_start');
      const refused = leadMemberId && leadMemberId !== project.leadMemberId ? await refuseMember(tx, leadMemberId) : null;
      if (refused) return refused;
      await tx
        .update(clientProjects)
        .set({ ...values, revision: project.revision + 1, updatedAt: new Date() })
        .where(eq(clientProjects.id, project.id));
      const fields = changedFields(project, values);
      await writeAudit(tx, { actor, action: 'project.update', entityType: 'project', entityId: project.id, fields });
      return { entityId: project.id };
    },
    load: findProject,
  });
}

/** `end` gives the columns that say how it ended, or why it cannot. */
function endProject(
  spec: {
    id: string;
    expectedRevision: number;
    verb: 'close' | 'cancel';
    input: Record<string, unknown>;
    end: (
      tx: BusinessTx,
      project: ProjectRecord,
    ) => Promise<{ status: 'selesai' } | { status: 'batal'; cancelReason: string } | MutationFailure>;
  },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProjectRecord>> {
  const { id, expectedRevision, verb, input, end } = spec;
  return runMutation({
    actor,
    operationId,
    kind: `project.${verb}`,
    input: { id, expectedRevision, ...input },
    run: async (tx) => {
      const locked = await lockOpenProject(tx, id);
      if ('ok' in locked) return locked;
      const { project } = locked;
      if (project.revision !== expectedRevision) return conflict(project.revision);
      const ended = await end(tx, project);
      if ('ok' in ended) return ended;
      await tx
        .update(clientProjects)
        .set({ ...ended, closedOn: todayJakarta(), revision: project.revision + 1, updatedAt: new Date() })
        .where(eq(clientProjects.id, project.id));
      await writeAudit(tx, {
        actor,
        action: `project.${verb}`,
        entityType: 'project',
        entityId: project.id,
        fields: ['status'],
      });
      return { entityId: project.id };
    },
    load: findProject,
  });
}

/**
 * Finishes a project for good. While there is unfinished work it asks with `open_items` first: that is
 * a deliverable, or a milestone whose amount can only be billed once it is finished. A milestone that is
 * billed by date needs no finishing.
 */
export function closeProject(
  id: string,
  { confirmOpenItems }: { confirmOpenItems: boolean },
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProjectRecord>> {
  const end = async (tx: BusinessTx, project: ProjectRecord) => {
    if (!confirmOpenItems) {
      const [work] = await tx
        .select({ open: count() })
        .from(projectDeliverables)
        .where(and(eq(projectDeliverables.projectId, project.id), ne(projectDeliverables.status, 'selesai')));
      const [steps] = await tx
        .select({ open: count() })
        .from(projectMilestones)
        .where(
          and(
            eq(projectMilestones.projectId, project.id),
            eq(projectMilestones.billWhen, 'selesai'),
            eq(projectMilestones.status, 'belum'),
          ),
        );
      if (work!.open + steps!.open > 0) return refusal('open_items');
    }
    return { status: 'selesai' } as const;
  };
  return endProject({ id, expectedRevision, verb: 'close', input: { confirmOpenItems }, end }, actor, operationId);
}

/** Stops a project for good. The reason can name people, so it is only stored with the project. */
export function cancelProject(
  id: string,
  reason: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProjectRecord>> {
  const cancelReason = reason.trim();
  const end = async () => (cancelReason ? ({ status: 'batal', cancelReason } as const) : refusal('cancel_reason_required'));
  return endProject({ id, expectedRevision, verb: 'cancel', input: { reason }, end }, actor, operationId);
}

/* ------------------------------------------------- what belongs to a project */

type ItemTable =
  | typeof projectDeliverables
  | typeof projectMilestones
  | typeof projectReviewPoints
  | typeof projectLinks
  | typeof projectCycles;

/**
 * Without `id` it is added, with `id` changed. `expectedRevision` goes with an `id`, except for review
 * points and links: they have no revision, so there the last one who saves wins.
 */
export type ItemTarget = { projectId: string; id?: string; expectedRevision?: number };

async function findItem<T extends ItemTable>(
  tx: Pick<BusinessTx, 'select'>,
  table: T,
  id: string,
): Promise<T['$inferSelect'] | null> {
  const [item] = await tx.select().from(table as PgTable).where(eq(table.id, id));
  return (item as T['$inferSelect'] | undefined) ?? null;
}

/**
 * Locks the client, the project and the item in this order, and stores `values`: what is undefined
 * keeps its stored value. `prepare` checks what depends on what is stored, and can add values.
 */
function saveItem<T extends ItemTable>(
  spec: {
    table: T;
    entityType: string;
    input: ItemTarget;
    values: Partial<T['$inferInsert']>;
    prepare?: (
      tx: BusinessTx,
      context: { project: ProjectRecord; stored: T['$inferSelect'] | null },
    ) => Promise<Partial<T['$inferInsert']> | MutationFailure>;
  },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<T['$inferSelect']>> {
  const { table, entityType, input, values, prepare } = spec;
  const { projectId, id, expectedRevision } = input;
  return runMutation<T['$inferSelect']>({
    actor,
    operationId,
    kind: `${entityType}.save`,
    input,
    run: async (tx) => {
      const locked = await lockOpenProject(tx, projectId);
      if ('ok' in locked) return locked;
      const { project } = locked;
      const stored = id === undefined ? null : await lockItem(tx, table, project.id, id);
      if (id !== undefined && !stored) return NOT_FOUND;
      const revision = stored && 'revision' in stored ? stored.revision : null;
      if (revision !== null && revision !== expectedRevision) return conflict(revision);
      const added = (await prepare?.(tx, { project, stored })) ?? {};
      if ('ok' in added) return added as MutationFailure;
      const next: Record<string, unknown> = { ...values, ...added };

      if (!stored) {
        const [created] = await tx
          .insert(table as PgTable)
          .values({ ...next, projectId: project.id })
          .returning({ id: table.id });
        const entityId = created!.id as string;
        await writeAudit(tx, { actor, action: `${entityType}.create`, entityType, entityId });
        return { entityId };
      }
      await tx
        .update(table as PgTable)
        .set({ ...next, ...(revision !== null && { revision: revision + 1 }), updatedAt: new Date() })
        .where(eq(table.id, stored.id));
      const fields = changedFields(stored, next);
      await writeAudit(tx, { actor, action: `${entityType}.update`, entityType, entityId: stored.id, fields });
      return { entityId: stored.id };
    },
    load: (tx, itemId) => findItem(tx, table, itemId),
  });
}

/** Null when it does not belong to this project. The caller holds the project. */
async function lockItem<T extends ItemTable>(
  tx: BusinessTx,
  table: T,
  projectId: string,
  id: string,
): Promise<T['$inferSelect'] | null> {
  if (!isUuid(id)) return null;
  const [item] = await tx
    .select()
    .from(table as PgTable)
    .where(and(eq(table.id, id), eq(table.projectId, projectId)))
    .for('no key update');
  return (item as T['$inferSelect'] | undefined) ?? null;
}

/** The place after the last one. */
async function nextSort(
  tx: BusinessTx,
  table: typeof projectDeliverables | typeof projectMilestones,
  projectId: string,
): Promise<number> {
  const [last] = await tx
    .select({ sort: max(table.sort) })
    .from(table as PgTable)
    .where(eq(table.projectId, projectId));
  return (last?.sort ?? -1) + 1;
}

/**
 * The team sets every status except `review`, which comes with the request to the client. One that is
 * in review can be taken up again or finished by hand.
 */
export function saveDeliverable(
  input: DeliverableInput & ItemTarget,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<DeliverableRecord>> {
  const { unit, title, status, dueOn, linkUrl, sort } = input;
  const assigneeId = storedId(input.assigneeId);
  return saveItem(
    {
      table: projectDeliverables,
      entityType: 'deliverable',
      input,
      values: { unit, title, status, assigneeId, dueOn, linkUrl, sort },
      prepare: async (tx, { project, stored }) => {
        if (status === 'review' && stored?.status !== 'review') return refusal('review_needs_request');
        const refused = assigneeId && assigneeId !== stored?.assigneeId ? await refuseMember(tx, assigneeId) : null;
        if (refused) return refused;
        return stored || sort !== undefined ? {} : { sort: await nextSort(tx, projectDeliverables, project.id) };
      },
    },
    actor,
    operationId,
  );
}

/** Without `amount` the stored one stays, so someone without `finance:view` can save the rest. */
export function saveMilestone(
  input: MilestoneInput & ItemTarget,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<MilestoneRecord>> {
  const { title, dueOn, amount, billWhen, sort } = input;
  return saveItem(
    {
      table: projectMilestones,
      entityType: 'milestone',
      input,
      values: { title, dueOn, amount, billWhen, sort },
      prepare: async (tx, { project, stored }) => {
        const due = dueOn === undefined ? (stored?.dueOn ?? null) : dueOn;
        if ((billWhen ?? stored?.billWhen) === 'tanggal' && due === null) return refusal('milestone_date_required');
        return stored || sort !== undefined ? {} : { sort: await nextSort(tx, projectMilestones, project.id) };
      },
    },
    actor,
    operationId,
  );
}

/** From then on its amount can be billed. It cannot be undone. */
export function completeMilestone(
  target: { projectId: string; id: string; expectedRevision: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<MilestoneRecord>> {
  const { projectId, id, expectedRevision } = target;
  return runMutation({
    actor,
    operationId,
    kind: 'milestone.complete',
    input: { projectId, id, expectedRevision },
    run: async (tx) => {
      const locked = await lockOpenProject(tx, projectId);
      if ('ok' in locked) return locked;
      const milestone = await lockItem(tx, projectMilestones, locked.project.id, id);
      if (!milestone) return NOT_FOUND;
      if (milestone.revision !== expectedRevision) return conflict(milestone.revision);
      if (milestone.status === 'selesai') return refusal('milestone_completed');
      await tx
        .update(projectMilestones)
        .set({ status: 'selesai', completedOn: todayJakarta(), revision: milestone.revision + 1, updatedAt: new Date() })
        .where(eq(projectMilestones.id, milestone.id));
      await writeAudit(tx, {
        actor,
        action: 'milestone.complete',
        entityType: 'milestone',
        entityId: milestone.id,
        fields: ['status', 'completedOn'],
      });
      return { entityId: milestone.id };
    },
    load: (tx, milestoneId) => findItem(tx, projectMilestones, milestoneId),
  });
}

export function saveReviewPoint(
  input: ReviewPointInput & Omit<ItemTarget, 'expectedRevision'>,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ReviewPointRecord>> {
  const { title, plannedOn, doneOn } = input;
  return saveItem(
    {
      table: projectReviewPoints,
      entityType: 'review_point',
      input,
      values: { title, plannedOn, doneOn },
      prepare: async () => (doneOn && doneOn > todayJakarta() ? refusal('date_in_future') : {}),
    },
    actor,
    operationId,
  );
}

export function saveProjectLink(
  input: ProjectLinkInput & Omit<ItemTarget, 'expectedRevision'>,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProjectLinkRecord>> {
  const { label, url } = input;
  return saveItem({ table: projectLinks, entityType: 'project_link', input, values: { label, url } }, actor, operationId);
}

export function saveCycle(
  input: CycleInput & ItemTarget,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<CycleRecord>> {
  const { period, focus, status, summary } = input;
  return saveItem(
    {
      table: projectCycles,
      entityType: 'project_cycle',
      input,
      values: { period, focus, status, summary },
      prepare: async (tx, { project, stored }) => {
        if (project.model === 'seed') return refusal('cycles_unavailable');
        // The project is locked, so nobody adds this month between this check and the insert.
        const [same] = await tx
          .select({ id: projectCycles.id })
          .from(projectCycles)
          .where(and(eq(projectCycles.projectId, project.id), eq(projectCycles.period, period)));
        return same && same.id !== stored?.id ? refusal('cycle_exists') : {};
      },
    },
    actor,
    operationId,
  );
}
