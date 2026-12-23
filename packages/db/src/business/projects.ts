import { and, arrayContains, asc, count, desc, eq, inArray, isNull, max, ne, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import {
  CLOSED_PROJECT_STATUSES,
  initialStage,
  OPEN_PROJECT_STATUSES,
  PROJECT_MESSAGES,
  projectCardOrder,
  todayJakarta,
  type ClientLocale,
  type CycleInput,
  type DeliverableInput,
  type IsoDate,
  type MilestoneInput,
  type OpenItems,
  type ProjectCancel,
  type ProjectCard,
  type ProjectClose,
  type ProjectInput,
  type ProjectLinkInput,
  type ProjectPatch,
  type ProjectRefusalCode,
  type ProjectStatus,
  type ReviewDecision,
  type ReviewPointInput,
  type ReviewRevokeReason,
  type ReviewState,
  type TeamStatus,
  type UnitSlug,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import {
  changedFields,
  clearInputHashes,
  conflict,
  invalid,
  lockEditableClient,
  NOT_FOUND,
  recordClientActivity,
  storedId,
  type ClientRecord,
} from './client-lock';
import { setClientStage } from './leads';
import { isUsableFilter, LIST_LIMIT, limitedList, matchesText, type LimitedList } from './lists';
import { milestoneMoneyFields } from './money-access';
import { replaceReviewLinks, reviewState } from './review-links';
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
  reviewDecisions,
  reviewLinks,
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

/** What a client was asked about one deliverable, and what they answered. */
export type DeliverableLink = {
  id: string;
  state: ReviewState;
  expiresAt: Date;
  revokeReason: ReviewRevokeReason | null;
  firstOpenedAt: Date | null;
  createdAt: Date;
  decisions: { decision: ReviewDecision; note: string | null; decidedByName: string; decidedAt: Date }[];
};

export type ProjectDetail = {
  project: ProjectRecord;
  clientName: string;
  /** The language of the pages that the client opens. */
  clientLocale: ClientLocale;
  /** Nothing can be written to such a project any more. */
  isAnonymized: boolean;
  leadMemberName: string | null;
  /** The approved proposal it was made from. */
  proposal: { id: string; number: string; versionNo: number } | null;
  /** Someone with the status `nonaktif` still has it, and it has to go to another person. */
  deliverables: LimitedList<
    DeliverableRecord & {
      assigneeName: string | null;
      assigneeStatus: TeamStatus | null;
      /** The newest first. */
      links: DeliverableLink[];
    }
  >;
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
  filter: {
    unit?: UnitSlug;
    leadMemberId?: string;
    status?: ProjectStatus | readonly ProjectStatus[];
    clientId?: string;
    /** Looked for in the names of the project and its client only: readers may not have `clients:view`. */
    q?: string;
  } = {},
): Promise<LimitedList<ProjectCard>> {
  const { unit, leadMemberId, clientId, status = OPEN_PROJECT_STATUSES, q } = filter;
  if (!isUsableFilter({ ids: [leadMemberId, clientId] })) return limitedList<ProjectCard>([]);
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
        clientId ? eq(clientProjects.clientId, clientId) : undefined,
        matchesText(q, clientProjects.name, clients.name),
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
  const ofDeliverables = and(
    eq(reviewLinks.kind, 'deliverable'),
    inArray(
      reviewLinks.targetId,
      db.select({ id: projectDeliverables.id }).from(projectDeliverables).where(eq(projectDeliverables.projectId, id)),
    ),
  );
  const [[found], deliverables, milestones, reviewPoints, links, cycles, clientLinks, decisions] = await Promise.all([
    db
      .select({
        project: clientProjects,
        clientName: clients.name,
        clientLocale: clients.locale,
        anonymizedAt: clients.anonymizedAt,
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
    db.select().from(reviewLinks).where(ofDeliverables).orderBy(desc(reviewLinks.createdAt)),
    db
      .select()
      .from(reviewDecisions)
      .where(inArray(reviewDecisions.linkId, db.select({ id: reviewLinks.id }).from(reviewLinks).where(ofDeliverables))),
  ]);
  if (!found) return null;
  const { project, clientName, clientLocale, anonymizedAt, leadMemberName, proposalId, number, versionNo } = found;
  const now = new Date();
  const linksOf = (deliverableId: string) =>
    clientLinks
      .filter(({ targetId }) => targetId === deliverableId)
      .map((link): DeliverableLink => {
        const its = decisions.filter(({ linkId }) => linkId === link.id);
        const { id: linkId, expiresAt, revokeReason, firstOpenedAt, createdAt } = link;
        return {
          id: linkId,
          state: reviewState(link, its, now),
          expiresAt,
          revokeReason,
          firstOpenedAt,
          createdAt,
          decisions: its.map(({ decision, note, decidedByName, decidedAt }) => ({ decision, note, decidedByName, decidedAt })),
        };
      });
  return {
    project,
    clientName,
    clientLocale,
    isAnonymized: anonymizedAt !== null,
    leadMemberName,
    proposal: proposalId !== null && number !== null && versionNo !== null ? { id: proposalId, number, versionNo } : null,
    deliverables: limitedList(deliverables.map(({ row, ...assignee }) => ({ ...row, ...assignee, links: linksOf(row.id) }))),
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

type LockedProject = { client: ClientRecord; project: ProjectRecord };

/** The project, locked after its client. A project never moves to another client. */
export async function lockProject(tx: BusinessTx, id: string): Promise<LockedProject | MutationFailure> {
  const found = isUuid(id) ? await findProject(tx, id) : null;
  if (!found) return NOT_FOUND;
  const client = await lockEditableClient(tx, found.clientId);
  if ('ok' in client) return client;
  const [project] = await tx.select().from(clientProjects).where(eq(clientProjects.id, found.id)).for('no key update');
  return project ? { client, project } : NOT_FOUND;
}

/** Refuses a project that is over: until it is opened again nothing of it changes. */
export async function lockOpenProject(tx: BusinessTx, id: string): Promise<LockedProject | MutationFailure> {
  const locked = await lockProject(tx, id);
  return 'project' in locked && isClosed(locked.project) ? refusal('project_closed') : locked;
}

/**
 * Null when this person can get work. Whoever has it already keeps it, so that needs no check. The lock
 * makes a deactivation that happens now wait, and the other way around.
 */
export async function refuseMember(tx: BusinessTx, memberId: string): Promise<MutationFailure | null> {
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

/** Whether a unit that is not among `next` still has a deliverable. The caller holds the project. */
async function isUnitInUse(tx: BusinessTx, project: ProjectRecord, next: UnitSlug[]): Promise<boolean> {
  const [used] = await tx
    .select({ id: projectDeliverables.id })
    .from(projectDeliverables)
    .where(
      and(
        eq(projectDeliverables.projectId, project.id),
        inArray(projectDeliverables.unit, project.units.filter((unit) => !next.includes(unit))),
      ),
    )
    .limit(1);
  return used !== undefined;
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
      if (units && (await isUnitInUse(tx, project, units))) return refusal('unit_in_use');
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

/**
 * What is unfinished: deliverables, and milestones that are billed once they are finished, with or
 * without an amount. A milestone that is billed by date needs no finishing.
 */
async function countOpenItems(tx: BusinessTx, projectId: string): Promise<OpenItems> {
  const [work] = await tx
    .select({ open: count() })
    .from(projectDeliverables)
    .where(and(eq(projectDeliverables.projectId, projectId), ne(projectDeliverables.status, 'selesai')));
  const [steps] = await tx
    .select({ open: count() })
    .from(projectMilestones)
    .where(
      and(
        eq(projectMilestones.projectId, projectId),
        eq(projectMilestones.billWhen, 'selesai'),
        eq(projectMilestones.status, 'belum'),
      ),
    );
  return { deliverables: work!.open, milestones: steps!.open };
}

/**
 * Nobody waits for the client of a project that ends, so what was sent goes back to the team. A link that
 * was answered stays readable.
 */
async function withdrawReviews(tx: BusinessTx, projectId: string, actor: Actor): Promise<void> {
  const waiting = await tx
    .update(projectDeliverables)
    .set({ status: 'dikerjakan', revision: sql`${projectDeliverables.revision} + 1`, updatedAt: new Date() })
    .where(and(eq(projectDeliverables.projectId, projectId), eq(projectDeliverables.status, 'review')))
    .returning({ id: projectDeliverables.id });
  for (const { id } of waiting) await replaceReviewLinks(tx, { kind: 'deliverable', targetId: id }, actor);
}

/**
 * Ends a project. `asksFor` says whether what is unfinished needs a confirmation. That names how much it
 * is: a save of an item leaves the revision of the project alone, so only the counts can tell that a
 * colleague has added something since the question.
 */
function endProject(
  spec: {
    id: string;
    expectedRevision: number;
    verb: 'close' | 'cancel';
    input: ProjectClose;
    end: { status: 'selesai' } | { status: 'batal'; cancelReason: string };
    asksFor: (open: OpenItems) => boolean;
  },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProjectRecord>> {
  const { id, expectedRevision, verb, input, end, asksFor } = spec;
  return runMutation({
    actor,
    operationId,
    kind: `project.${verb}`,
    input: { ...input, id, expectedRevision },
    run: async (tx) => {
      const locked = await lockOpenProject(tx, id);
      if ('ok' in locked) return locked;
      const { project } = locked;
      if (project.revision !== expectedRevision) return conflict(project.revision);
      if (end.status === 'batal' && !end.cancelReason) return refusal('cancel_reason_required');
      const openItems = await countOpenItems(tx, project.id);
      const seen = input.confirmOpenItems;
      const isSeen = seen?.deliverables === openItems.deliverables && seen.milestones === openItems.milestones;
      if (asksFor(openItems) && !isSeen) return { ...refusal('open_items'), openItems };
      await withdrawReviews(tx, project.id, actor);
      await tx
        .update(clientProjects)
        .set({ ...end, closedOn: todayJakarta(), revision: project.revision + 1, updatedAt: new Date() })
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

/** Finishes a project. While anything is unfinished it asks with `open_items` first. */
export function closeProject(
  id: string,
  input: ProjectClose,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProjectRecord>> {
  const asksFor = ({ deliverables, milestones }: OpenItems) => deliverables + milestones > 0;
  return endProject({ id, expectedRevision, verb: 'close', input, end: { status: 'selesai' }, asksFor }, actor, operationId);
}

/**
 * Stops a project for good. The reason can name people, so it is only stored with the project. Work that
 * stays undone is what cancelling is for, so it asks only for milestones that could never be billed
 * afterwards. It asks for one without an amount too, or the question would tell that there is one.
 */
export function cancelProject(
  id: string,
  input: ProjectCancel,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProjectRecord>> {
  const end = { status: 'batal', cancelReason: input.reason.trim() } as const;
  const asksFor = ({ milestones }: OpenItems) => milestones > 0;
  return endProject({ id, expectedRevision, verb: 'cancel', input, end, asksFor }, actor, operationId);
}

/** Takes a finished project up again. One that was cancelled stays so. */
export async function reopenProject(
  id: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProjectRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'project.reopen',
    input: { id, expectedRevision },
    run: async (tx) => {
      const locked = await lockProject(tx, id);
      if ('ok' in locked) return locked;
      const { client, project } = locked;
      if (project.revision !== expectedRevision) return conflict(project.revision);
      if (project.status === 'batal') return refusal('project_cancelled');
      if (project.status !== 'selesai') return refusal('project_open');
      await tx
        .update(clientProjects)
        .set({ status: 'berjalan', closedOn: null, revision: project.revision + 1, updatedAt: new Date() })
        .where(eq(clientProjects.id, project.id));
      await writeAudit(tx, {
        actor,
        action: 'project.reopen',
        entityType: 'project',
        entityId: project.id,
        // The day it was closed is stored nowhere else from now on.
        fields: ['status', `closedOn:${project.closedOn}`],
      });
      await setClientStage(tx, client, 'klien', actor);
      return { entityId: project.id };
    },
    load: findProject,
  });
}

/* ------------------------------------------------- what belongs to a project */

type ItemTable =
  | typeof projectDeliverables
  | typeof projectMilestones
  | typeof projectReviewPoints
  | typeof projectLinks
  | typeof projectCycles;

/** Without `id` it is added, with `id` changed. `expectedRevision` goes with an `id`. */
export type ItemTarget = { projectId: string; id?: string; expectedRevision?: number };
/** An item that is there already. */
export type StoredItem = Required<ItemTarget>;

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
      if (stored && stored.revision !== expectedRevision) return conflict(stored.revision);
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
        .set({ ...next, revision: stored.revision + 1, updatedAt: new Date() })
        .where(eq(table.id, stored.id));
      const fields = changedFields(stored, next);
      await writeAudit(tx, { actor, action: `${entityType}.update`, entityType, entityId: stored.id, fields });
      return { entityId: stored.id };
    },
    load: (tx, itemId) => findItem(tx, table, itemId),
  });
}

/** Null when it does not belong to this project. The caller holds the project. */
export async function lockItem<T extends ItemTable>(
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

/**
 * Removes what was added by mistake, for good. `refuse` says why an item has to stay. The answer is the
 * id alone, because there is nothing left to read.
 */
function removeItem<T extends ItemTable>(
  spec: {
    table: T;
    entityType: string;
    target: StoredItem;
    refuse?: (tx: BusinessTx, item: T['$inferSelect']) => Promise<MutationFailure | null>;
  },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ id: string }>> {
  const { table, entityType, target, refuse } = spec;
  const { projectId, id, expectedRevision } = target;
  return runMutation({
    actor,
    operationId,
    kind: `${entityType}.remove`,
    input: { projectId, id, expectedRevision },
    run: async (tx) => {
      const locked = await lockOpenProject(tx, projectId);
      if ('ok' in locked) return locked;
      const item = await lockItem(tx, table, locked.project.id, id);
      if (!item) return NOT_FOUND;
      if (item.revision !== expectedRevision) return conflict(item.revision);
      const refused = await refuse?.(tx, item);
      if (refused) return refused;
      await tx.delete(table as PgTable).where(eq(table.id, item.id));
      // Anonymizing the client finds operations by the records that are left, so it would miss these.
      await clearInputHashes(tx, [item.id]);
      await writeAudit(tx, { actor, action: `${entityType}.remove`, entityType, entityId: item.id });
      return { entityId: item.id };
    },
    load: async (_tx, itemId) => ({ id: itemId }),
  });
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
 * in review can be taken up again or finished by hand. That closes the link of the client, and so does
 * another title or another result, because the client would answer about something else.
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
        if (unit && unit !== stored?.unit && !project.units.includes(unit)) return refusal('unit_not_in_project');
        if (status === 'review' && stored?.status !== 'review') return refusal('review_needs_request');
        const refused = assigneeId && assigneeId !== stored?.assigneeId ? await refuseMember(tx, assigneeId) : null;
        if (refused) return refused;
        if (!stored) return sort === undefined ? { sort: await nextSort(tx, projectDeliverables, project.id) } : {};
        if (stored.status !== 'review' || changedFields(stored, { status, title, linkUrl }).length === 0) return {};
        await replaceReviewLinks(tx, { kind: 'deliverable', targetId: stored.id }, actor);
        return { status: status === undefined || status === 'review' ? 'dikerjakan' : status };
      },
    },
    actor,
    operationId,
  );
}

/** Only one that was added by hand, and that no client was ever asked about. */
export function removeDeliverable(
  target: StoredItem,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ id: string }>> {
  const refuse = async (tx: BusinessTx, item: DeliverableRecord) => {
    if (item.sourceScopeId !== null) return refusal('item_from_proposal');
    const [link] = await tx
      .select({ id: reviewLinks.id })
      .from(reviewLinks)
      .where(and(eq(reviewLinks.kind, 'deliverable'), eq(reviewLinks.targetId, item.id)))
      .limit(1);
    return link ? refusal('item_seen_by_client') : null;
  };
  return removeItem({ table: projectDeliverables, entityType: 'deliverable', target, refuse }, actor, operationId);
}

/** Whether a draft or issued invoice has this milestone. The caller holds the milestone. */
async function isBilled(_tx: BusinessTx, { invoiceId }: MilestoneRecord): Promise<boolean> {
  return invoiceId !== null;
}

/** Why what a milestone bills, and when, can no longer change. */
async function refuseSettled(tx: BusinessTx, milestone: MilestoneRecord): Promise<MutationFailure | null> {
  if (await isBilled(tx, milestone)) return refusal('milestone_billed');
  return milestone.status === 'selesai' ? refusal('milestone_locked') : null;
}

/**
 * Without `amount` the stored one stays, so someone without `finance:view` can save the rest.
 * `canSeeMoney` says whether this user has that right. It is checked here and not by the route, because
 * what counts depends on what is stored: see `milestoneMoneyFields`.
 */
export function saveMilestone(
  input: MilestoneInput & ItemTarget,
  { canSeeMoney }: { canSeeMoney: boolean },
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
        if (!canSeeMoney && milestoneMoneyFields(input, stored).length > 0) return refusal('finance_required');
        const isChanged = stored !== null && changedFields(stored, { title, dueOn, amount, billWhen }).length > 0;
        const refused = isChanged ? await refuseSettled(tx, stored) : null;
        if (refused) return refused;
        const due = dueOn === undefined ? (stored?.dueOn ?? null) : dueOn;
        if ((billWhen ?? stored?.billWhen) === 'tanggal' && due === null) return refusal('milestone_date_required');
        return stored || sort !== undefined ? {} : { sort: await nextSort(tx, projectMilestones, project.id) };
      },
    },
    actor,
    operationId,
  );
}

/** Locks one milestone of an open project and stores what `change` gives, or refuses. */
function changeMilestone(
  spec: {
    verb: 'complete' | 'reopen';
    target: StoredItem;
    change: (
      tx: BusinessTx,
      milestone: MilestoneRecord,
    ) => Promise<Pick<MilestoneRecord, 'status' | 'completedOn'> | MutationFailure>;
  },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<MilestoneRecord>> {
  const { verb, target, change } = spec;
  const { projectId, id, expectedRevision } = target;
  return runMutation({
    actor,
    operationId,
    kind: `milestone.${verb}`,
    input: { projectId, id, expectedRevision },
    run: async (tx) => {
      const locked = await lockOpenProject(tx, projectId);
      if ('ok' in locked) return locked;
      const milestone = await lockItem(tx, projectMilestones, locked.project.id, id);
      if (!milestone) return NOT_FOUND;
      if (milestone.revision !== expectedRevision) return conflict(milestone.revision);
      const changed = await change(tx, milestone);
      if ('ok' in changed) return changed;
      await tx
        .update(projectMilestones)
        .set({ ...changed, revision: milestone.revision + 1, updatedAt: new Date() })
        .where(eq(projectMilestones.id, milestone.id));
      await writeAudit(tx, {
        actor,
        action: `milestone.${verb}`,
        entityType: 'milestone',
        entityId: milestone.id,
        fields: ['status', 'completedOn'],
      });
      return { entityId: milestone.id };
    },
    load: (tx, milestoneId) => findItem(tx, projectMilestones, milestoneId),
  });
}

/** From then on its amount can be billed. */
export function completeMilestone(
  target: StoredItem,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<MilestoneRecord>> {
  const change = async (_tx: BusinessTx, { status }: MilestoneRecord) =>
    status === 'selesai'
      ? refusal('milestone_completed')
      : ({ status: 'selesai', completedOn: todayJakarta() } as const);
  return changeMilestone({ verb: 'complete', target, change }, actor, operationId);
}

/** Takes the completion back, as long as nothing was billed for it. */
export function reopenMilestone(
  target: StoredItem,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<MilestoneRecord>> {
  const change = async (tx: BusinessTx, milestone: MilestoneRecord) => {
    if (milestone.status !== 'selesai') return refusal('milestone_open');
    if (await isBilled(tx, milestone)) return refusal('milestone_billed');
    return { status: 'belum', completedOn: null } as const;
  };
  return changeMilestone({ verb: 'reopen', target, change }, actor, operationId);
}

/** Only one that was added by hand and is not finished. A step of the proposal can be without an amount. */
export function removeMilestone(
  target: StoredItem,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ id: string }>> {
  const refuse = async (tx: BusinessTx, item: MilestoneRecord) => {
    if (item.sourceMilestoneId !== null || item.sourceInstallmentId !== null) return refusal('item_from_proposal');
    return refuseSettled(tx, item);
  };
  return removeItem({ table: projectMilestones, entityType: 'milestone', target, refuse }, actor, operationId);
}

export function saveReviewPoint(
  input: ReviewPointInput & ItemTarget,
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

/** Only one that no client was asked to look at. */
export function removeReviewPoint(
  target: StoredItem,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ id: string }>> {
  const refuse = async (_tx: BusinessTx, { reviewLinkId }: ReviewPointRecord) =>
    reviewLinkId === null ? null : refusal('item_seen_by_client');
  return removeItem({ table: projectReviewPoints, entityType: 'review_point', target, refuse }, actor, operationId);
}

export function saveProjectLink(
  input: ProjectLinkInput & ItemTarget,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProjectLinkRecord>> {
  const { label, url } = input;
  return saveItem({ table: projectLinks, entityType: 'project_link', input, values: { label, url } }, actor, operationId);
}

export function removeProjectLink(
  target: StoredItem,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ id: string }>> {
  return removeItem({ table: projectLinks, entityType: 'project_link', target }, actor, operationId);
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
