import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  expenseCategoryLabel,
  periodRange,
  todayJakarta,
  type ExpenseFund,
  type ExpenseInput,
  type MoneyStatus,
  type Period,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { changedFields, conflict, lockEditableClient, NOT_FOUND, storedId } from './client-lock';
import { attachFile, detachFile } from './files';
import { findLinks, passthroughBalances, refusal } from './finance-shared';
import { refuseFeeExpenseChange, undoPlacementPayment } from './kol-fee-expense';
import { isUsableFilter, LIST_LIMIT, limitedList, type LimitedList } from './lists';
import { getBusinessDb, runMutation, writeAudit, type Actor, type BusinessTx, type MutationFailure, type MutationResult } from './runtime';
import { clientProjects, clients, expenseCategories, expenses, teamMembers } from './schema';

type ExpenseRow = typeof expenses.$inferSelect;
/** `talangan`: more was spent for this client than it paid to be passed on. */
export type ExpenseRecord = ExpenseRow & { warning: 'talangan' | null };
export type ExpenseCategoryRecord = Pick<typeof expenseCategories.$inferSelect, 'key' | 'label' | 'active'>;
export type ExpenseListItem = ExpenseRow & {
  categoryLabel: string;
  clientName: string | null;
  projectName: string | null;
  teamMemberName: string | null;
  /** The expense that corrects this one. */
  replacedById: string | null;
};

/* ---------------------------------------------------------------- reading */

/** The inactive ones too, because older expenses still have them. */
export async function listExpenseCategories(): Promise<ExpenseCategoryRecord[]> {
  const found = await getBusinessDb()
    .select({ key: expenseCategories.key, label: expenseCategories.label, active: expenseCategories.active })
    .from(expenseCategories)
    .orderBy(asc(expenseCategories.sort), asc(expenseCategories.key));
  return found.map((category) => ({ ...category, label: expenseCategoryLabel(category) }));
}

/** Without `status` only the valid ones, which are what the reports count. */
export async function listExpenses(
  filter: {
    period?: Period;
    categoryKey?: string;
    projectId?: string;
    clientId?: string;
    fund?: ExpenseFund;
    status?: MoneyStatus;
  } = {},
): Promise<LimitedList<ExpenseListItem>> {
  const { period, categoryKey, projectId, clientId, fund, status = 'sah' } = filter;
  if (!isUsableFilter({ ids: [projectId, clientId] })) return limitedList<ExpenseListItem>([]);
  const range = period && periodRange(period);
  const replacement = alias(expenses, 'replacement');
  const rows = await getBusinessDb()
    .select({
      expense: expenses,
      categoryLabel: expenseCategories.label,
      clientName: clients.name,
      projectName: clientProjects.name,
      teamMemberName: teamMembers.name,
      replacedById: replacement.id,
    })
    .from(expenses)
    .innerJoin(expenseCategories, eq(expenseCategories.key, expenses.categoryKey))
    .leftJoin(clients, eq(clients.id, expenses.clientId))
    .leftJoin(clientProjects, eq(clientProjects.id, expenses.projectId))
    .leftJoin(teamMembers, eq(teamMembers.id, expenses.teamMemberId))
    .leftJoin(replacement, eq(replacement.replacesId, expenses.id))
    .where(
      and(
        eq(expenses.status, status),
        range ? sql`${expenses.spentOn} between ${range.start}::date and ${range.end}::date` : undefined,
        categoryKey ? eq(expenses.categoryKey, categoryKey) : undefined,
        projectId ? eq(expenses.projectId, projectId) : undefined,
        clientId ? eq(expenses.clientId, clientId) : undefined,
        fund ? eq(expenses.fund, fund) : undefined,
      ),
    )
    .orderBy(desc(expenses.spentOn), desc(expenses.createdAt), asc(expenses.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(
    rows.map(({ expense, categoryLabel, ...names }) => ({
      ...expense,
      ...names,
      categoryLabel: expenseCategoryLabel({ key: expense.categoryKey, label: categoryLabel }),
    })),
  );
}

async function findExpense(tx: Pick<BusinessTx, 'select' | 'execute'>, id: string): Promise<ExpenseRecord | null> {
  const [expense] = await tx.select().from(expenses).where(eq(expenses.id, id));
  if (!expense) return null;
  const { fund, status, clientId } = expense;
  const isCounted = fund === 'titipan' && status === 'sah' && clientId !== null;
  const [own] = isCounted ? await passthroughBalances(tx, { clientId }) : [];
  return { ...expense, warning: own && own.balance < 0 ? 'talangan' : null };
}

export async function getExpense(id: string): Promise<ExpenseRecord | null> {
  return isUuid(id) ? findExpense(getBusinessDb(), id) : null;
}

/* ----------------------------------------------------------------- saving */

/** The client is locked before its expense. An expense never moves to another client. */
async function lockExpense(tx: BusinessTx, id: string): Promise<ExpenseRow | MutationFailure> {
  const [found] = isUuid(id) ? await tx.select({ clientId: expenses.clientId }).from(expenses).where(eq(expenses.id, id)) : [];
  if (!found) return NOT_FOUND;
  if (found.clientId) {
    const client = await lockEditableClient(tx, found.clientId);
    if ('ok' in client) return client;
  }
  const [expense] = await tx.select().from(expenses).where(eq(expenses.id, id)).for('update');
  return expense ?? NOT_FOUND;
}

/** A project says whose it is, so its client can be left out. */
async function withClient(tx: BusinessTx, input: ExpenseInput): Promise<ExpenseInput> {
  const values = {
    ...input,
    clientId: storedId(input.clientId),
    projectId: storedId(input.projectId),
    teamMemberId: storedId(input.teamMemberId),
    proofFileId: storedId(input.proofFileId),
  };
  if (values.clientId || !values.projectId) return values;
  const [project] = await tx
    .select({ clientId: clientProjects.clientId })
    .from(clientProjects)
    .where(eq(clientProjects.id, values.projectId));
  return { ...values, clientId: project?.clientId ?? null };
}

/** Why these values cannot be stored. What an expense has already needs no check. */
async function refuseValues(
  tx: BusinessTx,
  { categoryKey, teamMemberId }: Pick<ExpenseInput, 'categoryKey' | 'teamMemberId'>,
  stored: ExpenseRow | null,
): Promise<MutationFailure | null> {
  if (categoryKey !== stored?.categoryKey) {
    const [category] = await tx
      .select({ active: expenseCategories.active })
      .from(expenseCategories)
      .where(eq(expenseCategories.key, categoryKey));
    if (!category?.active) return refusal('category_unavailable', 'categoryKey');
  }
  if (teamMemberId && teamMemberId !== stored?.teamMemberId) {
    const [member] = await tx.select({ id: teamMembers.id }).from(teamMembers).where(eq(teamMembers.id, teamMemberId));
    if (!member) return refusal('member_not_found', 'teamMemberId');
  }
  return null;
}

/** Stores a new expense, with `replaced` in the place of that one. The caller holds that one. */
export async function insertExpense(
  tx: BusinessTx,
  values: ExpenseInput,
  actor: Actor,
  replaced: ExpenseRow | null = null,
): Promise<{ entityId: string } | MutationFailure> {
  const createdBy = actor.userId;
  if (!createdBy) throw new Error('Only a signed-in user can record an expense.');
  const { spentOn, categoryKey, description, amount, fund, clientId, projectId, teamMemberId, vendor, proofFileId, proofUrl } = values;
  if (fund === 'titipan' && !clientId) return refusal('client_required', 'clientId');
  // The replaced one is held together with its client already.
  if (clientId && clientId !== replaced?.clientId) {
    const client = await lockEditableClient(tx, clientId);
    if ('ok' in client) return client;
  }
  if (spentOn > todayJakarta()) return refusal('future_date', 'spentOn');
  if (projectId) {
    const links = clientId ? await findLinks(tx, clientId, { projectId }) : refusal('project_not_found', 'projectId');
    if ('ok' in links) return links;
  }
  const refused = await refuseValues(tx, values, replaced);
  if (refused) return refused;
  const [created] = await tx
    .insert(expenses)
    .values({
      spentOn,
      categoryKey,
      description,
      amount,
      fund,
      clientId,
      projectId,
      teamMemberId,
      vendor,
      proofFileId,
      proofUrl,
      replacesId: replaced?.id,
      createdBy,
    })
    .returning({ id: expenses.id });
  const entityId = created!.id;
  const isAttached =
    !proofFileId ||
    (await attachFile(tx, { fileId: proofFileId, ownerType: 'expense', ownerId: entityId, actor, movedFrom: replaced?.id }));
  if (!isAttached) return refusal('proof_unavailable', 'proofFileId');
  await writeAudit(tx, { actor, action: 'expense.create', entityType: 'expense', entityId });
  return { entityId };
}

/**
 * Without `id` this records an expense. With `id` only what no report adds up can change: the amount, the
 * date, the fund, the client and the project need `replaceExpense`.
 */
export async function saveExpense(
  input: ExpenseInput & { id?: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ExpenseRecord>> {
  const { id, expectedRevision, ...sent } = input;
  return runMutation({
    actor,
    operationId,
    kind: 'expense.save',
    input,
    run: async (tx) => {
      const values = await withClient(tx, sent);
      if (id === undefined) return insertExpense(tx, values, actor);
      const stored = await lockExpense(tx, id);
      if ('ok' in stored) return stored;
      if (stored.status === 'batal') return refusal('expense_void');
      if (stored.revision !== expectedRevision) return conflict(stored.revision);
      const { spentOn, amount, fund } = values;
      // A field that was not sent stays as it is, so it is no change either.
      const clientId = sent.clientId === undefined && sent.projectId === undefined ? undefined : values.clientId;
      if (changedFields(stored, { spentOn, amount, fund, clientId, projectId: values.projectId }).length > 0) {
        return refusal('expense_locked');
      }
      // The fee of a creator stays one, or the costs per category would no longer say so.
      const linked = values.categoryKey === stored.categoryKey ? null : await refuseFeeExpenseChange(tx, stored.id);
      if (linked) return linked;
      const refused = await refuseValues(tx, values, stored);
      if (refused) return refused;
      const { categoryKey, description, vendor, teamMemberId, proofFileId, proofUrl } = values;
      if (proofFileId && proofFileId !== stored.proofFileId) {
        const isAttached = await attachFile(tx, { fileId: proofFileId, ownerType: 'expense', ownerId: stored.id, actor });
        if (!isAttached) return refusal('proof_unavailable', 'proofFileId');
      }
      const next = { categoryKey, description, vendor, teamMemberId, proofFileId, proofUrl };
      await tx
        .update(expenses)
        .set({ ...next, revision: stored.revision + 1, updatedAt: new Date() })
        .where(eq(expenses.id, stored.id));
      if (stored.proofFileId && proofFileId !== undefined && proofFileId !== stored.proofFileId) {
        await detachFile(tx, stored.proofFileId);
      }
      const fields = changedFields(stored, next);
      await writeAudit(tx, { actor, action: 'expense.update', entityType: 'expense', entityId: stored.id, fields });
      return { entityId: stored.id };
    },
    load: findExpense,
  });
}

async function cancelExpense(tx: BusinessTx, { id, revision }: ExpenseRow, reason: string, actor: Actor): Promise<void> {
  await tx
    .update(expenses)
    .set({ status: 'batal', voidReason: reason, revision: revision + 1, updatedAt: new Date() })
    .where(eq(expenses.id, id));
  await writeAudit(tx, { actor, action: 'expense.void', entityType: 'expense', entityId: id, fields: ['status'] });
}

async function lockForCorrection(
  tx: BusinessTx,
  id: string,
  reason: string,
  expectedRevision: number,
): Promise<ExpenseRow | MutationFailure> {
  const stored = await lockExpense(tx, id);
  if ('ok' in stored) return stored;
  if (stored.status === 'batal') return refusal('expense_void');
  if (stored.revision !== expectedRevision) return conflict(stored.revision);
  return reason.trim() ? stored : refusal('reason_required', 'reason');
}

/** Cancelling what paid the fee of a creator makes that fee unpaid again. */
export async function voidExpense(
  id: string,
  reason: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ExpenseRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'expense.void',
    input: { id, reason, expectedRevision },
    run: async (tx) => {
      const stored = await lockForCorrection(tx, id, reason, expectedRevision);
      if ('ok' in stored) return stored;
      await cancelExpense(tx, stored, reason.trim(), actor);
      await undoPlacementPayment(tx, stored.id, actor);
      return { entityId: stored.id };
    },
    load: findExpense,
  });
}

/**
 * Cancels an expense and stores the corrected one, together or not at all. The proof moves along unless
 * another one is sent; then the old one stays with the old expense. Gives the new expense.
 */
export async function replaceExpense(
  id: string,
  input: ExpenseInput & { reason: string },
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ExpenseRecord>> {
  const { reason, ...sent } = input;
  return runMutation({
    actor,
    operationId,
    kind: 'expense.replace',
    input: { ...input, id, expectedRevision },
    run: async (tx) => {
      const values = await withClient(tx, sent);
      const [found] = isUuid(id) ? await tx.select({ clientId: expenses.clientId }).from(expenses).where(eq(expenses.id, id)) : [];
      // The correction can move it to another client. Two clients are always locked in the order of their ids.
      const clientIds = [found?.clientId, values.clientId].filter((clientId) => clientId != null);
      for (const clientId of [...new Set(clientIds)].sort()) {
        const client = await lockEditableClient(tx, clientId);
        if ('ok' in client) return client;
      }
      const stored = await lockForCorrection(tx, id, reason, expectedRevision);
      if ('ok' in stored) return stored;
      const linked = await refuseFeeExpenseChange(tx, stored.id);
      if (linked) return linked;
      const { clientId, projectId, teamMemberId, vendor, proofFileId, proofUrl } = stored;
      const kept = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as ExpenseInput;
      const next: ExpenseInput = { clientId, projectId, teamMemberId, vendor, proofFileId, proofUrl, ...kept };
      await cancelExpense(tx, stored, reason.trim(), actor);
      if (proofFileId && next.proofFileId === proofFileId) {
        await tx.update(expenses).set({ proofFileId: null }).where(eq(expenses.id, stored.id));
      }
      return insertExpense(tx, next, actor, stored);
    },
    load: findExpense,
  });
}
