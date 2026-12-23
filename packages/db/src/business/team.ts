import { and, asc, eq, exists, getTableColumns, inArray, isNotNull, ne, notInArray, or, sql, type SQL } from 'drizzle-orm';
import {
  needsNewAssignee,
  OPEN_PROJECT_STATUSES,
  PROJECT_MESSAGES,
  teamLoadState,
  weekOf,
  type DeliverableStatus,
  type IsoDate,
  type ProjectRefusalCode,
  type ProjectStatus,
  type TeamLoadState,
  type TeamMemberInput,
  type UnitSlug,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { users } from '../schema';
import { changedFields, conflict, invalid, NOT_FOUND, storedId } from './client-lock';
import { LIST_LIMIT, limitedList, type LimitedList } from './lists';
import {
  getBusinessDb,
  runMutation,
  writeAudit,
  type Actor,
  type BusinessTx,
  type MutationFailure,
  type MutationResult,
} from './runtime';
import { clientProjects, clients, projectDeliverables, teamMembers } from './schema';

/*
 * The people who do the work. `defaultRate` and `rateUnit` are money: see money-access.ts. Email and
 * WhatsApp are for `team:view` only, so other menus get `listAssignees`.
 *
 * A write locks the member and then the account it links, and nothing else: see client-lock.ts.
 */

export type TeamMemberRecord = typeof teamMembers.$inferSelect;

export type WorkLoad = {
  /** What this person works on now or waits for the client with, in projects that run. */
  active: number;
  /** Unfinished work in projects that run, due from Monday to Sunday of this week, also if that is over. */
  dueThisWeek: number;
  /** Unfinished work in projects that run, due before today. */
  overdue: number;
  state: TeamLoadState;
};
export type TeamMemberLoad = WorkLoad & { member: TeamMemberRecord };
export type Assignee = WorkLoad & Pick<TeamMemberRecord, 'id' | 'name' | 'status' | 'maxActive'>;

export type MemberWork = {
  id: string;
  title: string;
  unit: UnitSlug | null;
  status: DeliverableStatus;
  dueOn: IsoDate | null;
  projectId: string;
  projectName: string;
  projectStatus: ProjectStatus;
  clientName: string;
  /** The person stopped, so it has to go to someone else. */
  needsNewAssignee: boolean;
};

const refusal = (code: ProjectRefusalCode) => invalid(code, PROJECT_MESSAGES[code]);

/* ---------------------------------------------------------------- reading */

/** Everyone with what they have to do, active people first, in one query. */
export async function teamLoad(today: IsoDate, { memberId }: { memberId?: string } = {}): Promise<LimitedList<TeamMemberLoad>> {
  if (memberId !== undefined && !isUuid(memberId)) return limitedList<TeamMemberLoad>([]);
  const { start, end } = weekOf(today);
  const { status, dueOn } = projectDeliverables;
  const countOf = (condition: SQL) =>
    sql<number>`(count(*) filter (where ${clientProjects.id} is not null and ${condition}))::int`;
  const rows = await getBusinessDb()
    .select({
      member: getTableColumns(teamMembers),
      active: countOf(inArray(status, ['dikerjakan', 'review'])),
      dueThisWeek: countOf(sql`${dueOn} between ${start} and ${end}`),
      overdue: countOf(sql`${dueOn} < ${today}`),
    })
    .from(teamMembers)
    .leftJoin(projectDeliverables, and(eq(projectDeliverables.assigneeId, teamMembers.id), ne(status, 'selesai')))
    .leftJoin(clientProjects, and(eq(clientProjects.id, projectDeliverables.projectId), eq(clientProjects.status, 'berjalan')))
    .where(memberId === undefined ? undefined : eq(teamMembers.id, memberId))
    .groupBy(teamMembers.id)
    .orderBy(asc(teamMembers.status), sql`lower(${teamMembers.name})`, asc(teamMembers.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(rows.map((row) => ({ ...row, state: teamLoadState(row.active, row.member.maxActive) })));
}

/** For choosing who does something, by people who may not open the team: no contacts, no rate, no account. */
export async function listAssignees(today: IsoDate): Promise<LimitedList<Assignee>> {
  const { items, limitReached } = await teamLoad(today);
  return {
    items: items.map(({ member: { id, name, status, maxActive }, ...load }) => ({ id, name, status, maxActive, ...load })),
    limitReached,
  };
}

/** What this person still has to do in projects that are open, the nearest date first. */
export async function listMemberWork(memberId: string): Promise<LimitedList<MemberWork>> {
  if (!isUuid(memberId)) return limitedList<MemberWork>([]);
  const rows = await getBusinessDb()
    .select({
      id: projectDeliverables.id,
      title: projectDeliverables.title,
      unit: projectDeliverables.unit,
      status: projectDeliverables.status,
      dueOn: projectDeliverables.dueOn,
      projectId: clientProjects.id,
      projectName: clientProjects.name,
      projectStatus: clientProjects.status,
      clientName: clients.name,
      memberStatus: teamMembers.status,
    })
    .from(projectDeliverables)
    .innerJoin(teamMembers, eq(teamMembers.id, projectDeliverables.assigneeId))
    .innerJoin(clientProjects, eq(clientProjects.id, projectDeliverables.projectId))
    .innerJoin(clients, eq(clients.id, clientProjects.clientId))
    .where(
      and(
        eq(projectDeliverables.assigneeId, memberId),
        ne(projectDeliverables.status, 'selesai'),
        inArray(clientProjects.status, [...OPEN_PROJECT_STATUSES]),
      ),
    )
    // Postgres puts what has no date last.
    .orderBy(asc(projectDeliverables.dueOn), asc(clientProjects.name), asc(projectDeliverables.sort), asc(projectDeliverables.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(
    rows.map(({ memberStatus, ...work }) => ({ ...work, needsNewAssignee: needsNewAssignee(memberStatus, work.status) })),
  );
}

/**
 * The accounts that can still be linked, and the one `memberId` has already. Ids and names only: the
 * email address and the role of an account are for Settings.
 */
export async function listLinkableAccounts({ memberId }: { memberId?: string } = {}): Promise<LimitedList<{ id: string; name: string }>> {
  const db = getBusinessDb();
  const linked = db.select({ id: sql<string>`${teamMembers.userId}` }).from(teamMembers).where(isNotNull(teamMembers.userId));
  const isOwn =
    memberId !== undefined && isUuid(memberId)
      ? exists(
          db
            .select({ id: teamMembers.id })
            .from(teamMembers)
            .where(and(eq(teamMembers.id, memberId), eq(teamMembers.userId, users.id))),
        )
      : undefined;
  const rows = await db
    .select({ id: users.id, name: users.displayName })
    .from(users)
    .where(or(and(eq(users.status, 'active'), notInArray(users.id, linked)), isOwn))
    .orderBy(sql`lower(${users.displayName})`, asc(users.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(rows);
}

/* ---------------------------------------------------------------- writing */

async function findMember(tx: Pick<BusinessTx, 'select'>, id: string): Promise<TeamMemberRecord | null> {
  const [member] = await tx.select().from(teamMembers).where(eq(teamMembers.id, id));
  return member ?? null;
}

/** It waits for whoever gives this person work right now, and they for it. */
async function lockMember(tx: BusinessTx, id: string): Promise<TeamMemberRecord | null> {
  if (!isUuid(id)) return null;
  const [member] = await tx.select().from(teamMembers).where(eq(teamMembers.id, id)).for('no key update');
  return member ?? null;
}

/** Null when this account can be linked. The lock keeps two members from taking it at the same time. */
async function refuseAccount(tx: BusinessTx, userId: string): Promise<MutationFailure | null> {
  const [account] = isUuid(userId)
    ? await tx.select({ status: users.status }).from(users).where(eq(users.id, userId)).for('no key update')
    : [];
  if (account?.status !== 'active') return refusal('account_not_found');
  const [other] = await tx.select({ id: teamMembers.id }).from(teamMembers).where(eq(teamMembers.userId, userId));
  return other ? refusal('account_taken') : null;
}

/**
 * With `id` it changes a member: what is left out keeps its stored value, so someone without
 * `finance:view` can save the rest. A link to an account only says who that is, and gives no rights.
 */
export async function saveTeamMember(
  input: TeamMemberInput & { id?: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<TeamMemberRecord>> {
  const { id, expectedRevision, name, kind, units, maxActive, defaultRate, rateUnit, email, whatsappDigits, status } = input;
  const userId = storedId(input.userId);
  const values = { name, kind, userId, units, maxActive, defaultRate, rateUnit, email, whatsappDigits, status };
  return runMutation({
    actor,
    operationId,
    kind: 'team_member.save',
    input,
    run: async (tx) => {
      const stored = id === undefined ? null : await lockMember(tx, id);
      if (id !== undefined && !stored) return NOT_FOUND;
      if (stored && stored.revision !== expectedRevision) return conflict(stored.revision);
      // It has a permission of its own.
      if (status === 'nonaktif') return refusal('member_deactivate_separately');
      const rate = defaultRate === undefined ? (stored?.defaultRate ?? null) : defaultRate;
      const unit = rateUnit === undefined ? (stored?.rateUnit ?? null) : rateUnit;
      if ((rate === null) !== (unit === null)) return refusal('rate_incomplete');
      const refused = userId && userId !== stored?.userId ? await refuseAccount(tx, userId) : null;
      if (refused) return refused;

      if (!stored) {
        const [created] = await tx.insert(teamMembers).values(values).returning({ id: teamMembers.id });
        const entityId = created!.id;
        await writeAudit(tx, { actor, action: 'team_member.create', entityType: 'team_member', entityId });
        return { entityId };
      }
      await tx
        .update(teamMembers)
        .set({ ...values, revision: stored.revision + 1, updatedAt: new Date() })
        .where(eq(teamMembers.id, stored.id));
      const fields = changedFields(stored, values);
      await writeAudit(tx, { actor, action: 'team_member.update', entityType: 'team_member', entityId: stored.id, fields });
      return { entityId: stored.id };
    },
    load: findMember,
  });
}

/** This person gets no new work. What they have stays with them until someone moves it, and so does their account. */
export async function deactivateTeamMember(
  id: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<TeamMemberRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'team_member.deactivate',
    input: { id, expectedRevision },
    run: async (tx) => {
      const member = await lockMember(tx, id);
      if (!member) return NOT_FOUND;
      if (member.revision !== expectedRevision) return conflict(member.revision);
      if (member.status === 'nonaktif') return refusal('member_deactivated');
      await tx
        .update(teamMembers)
        .set({ status: 'nonaktif', revision: member.revision + 1, updatedAt: new Date() })
        .where(eq(teamMembers.id, member.id));
      await writeAudit(tx, {
        actor,
        action: 'team_member.deactivate',
        entityType: 'team_member',
        entityId: member.id,
        fields: ['status'],
      });
      return { entityId: member.id };
    },
    load: findMember,
  });
}
