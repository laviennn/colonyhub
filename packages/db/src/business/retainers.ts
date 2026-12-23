import crypto from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, lt, max, ne, or, sql } from 'drizzle-orm';
import {
  clampDay,
  invoiceTotals,
  periodOf,
  shiftDate,
  shiftPeriod,
  todayJakarta,
  type InvoiceLineInput,
  type IsoDate,
  type Period,
  type RetainerInput,
  type RetainerStatus,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { changedFields, conflict, lockClient, lockEditableClient, NOT_FOUND, storedId, type ClientRecord } from './client-lock';
import { findLinks, refusal } from './finance-shared';
import { insertInvoiceDraft } from './invoices';
import { isUsableFilter, LIST_LIMIT, limitedList, type LimitedList } from './lists';
import { getBusinessDb, runMutation, writeAudit, type Actor, type BusinessTx, type MutationFailure, type MutationResult } from './runtime';
import { clientProjects, clients, invoices, proposals, proposalVersions, retainers } from './schema';
import { errorName } from './worker-runs';

/* Retainers hold amounts, so what these functions give needs `finance:view`, except `listRetainerContracts`. */

export type RetainerRecord = typeof retainers.$inferSelect;
export type RetainerListItem = RetainerRecord & { clientName: string; projectName: string | null; monthlyTotal: number };

/* ---------------------------------------------------------------- reading */

async function findRetainer(tx: Pick<BusinessTx, 'select'>, id: string): Promise<RetainerRecord | null> {
  const [retainer] = await tx.select().from(retainers).where(eq(retainers.id, id));
  return retainer ?? null;
}

async function readRetainers(filter: { id?: string; status?: RetainerStatus; clientId?: string }): Promise<RetainerListItem[]> {
  const { id, status, clientId } = filter;
  const rows = await getBusinessDb()
    .select({ retainer: retainers, clientName: clients.name, projectName: clientProjects.name })
    .from(retainers)
    .innerJoin(clients, eq(clients.id, retainers.clientId))
    .leftJoin(clientProjects, eq(clientProjects.id, retainers.projectId))
    .where(
      and(
        id ? eq(retainers.id, id) : undefined,
        status ? eq(retainers.status, status) : undefined,
        clientId ? eq(retainers.clientId, clientId) : undefined,
      ),
    )
    .orderBy(
      sql`array_position(array['menunggu', 'aktif', 'jeda', 'selesai'], ${retainers.status})`,
      sql`lower(${clients.name})`,
      asc(retainers.id),
    )
    .limit(LIST_LIMIT + 1);
  return rows.map(({ retainer, ...names }) => ({ ...retainer, ...names, monthlyTotal: invoiceTotals(retainer.linesJson).total }));
}

/** What waits for a decision comes first. */
export async function listRetainers(
  filter: { status?: RetainerStatus; clientId?: string } = {},
): Promise<LimitedList<RetainerListItem>> {
  if (!isUsableFilter({ ids: [filter.clientId] })) return limitedList<RetainerListItem>([]);
  return limitedList(await readRetainers(filter));
}

export async function getRetainer(id: string): Promise<RetainerListItem | null> {
  return isUuid(id) ? ((await readRetainers({ id }))[0] ?? null) : null;
}

export type RetainerContract = { retainerId: string; clientId: string; clientName: string; name: string; expiresOn: IsoDate };

/**
 * The active retainers with an end date, to be shown among the renewals as contracts. Without amounts,
 * because renewals only need `clients:view`. `before` leaves out that date itself.
 */
export async function listRetainerContracts(
  filter: { clientId?: string; before?: IsoDate } = {},
): Promise<RetainerContract[]> {
  const { clientId, before } = filter;
  if (!isUsableFilter({ ids: [clientId], dates: [before] })) return [];
  return getBusinessDb()
    .select({
      retainerId: retainers.id,
      clientId: retainers.clientId,
      clientName: clients.name,
      name: retainers.name,
      expiresOn: sql<IsoDate>`${retainers.endsOn}`,
    })
    .from(retainers)
    .innerJoin(clients, eq(clients.id, retainers.clientId))
    .where(
      and(
        eq(retainers.status, 'aktif'),
        isNotNull(retainers.endsOn),
        clientId ? eq(retainers.clientId, clientId) : undefined,
        before ? lt(retainers.endsOn, before) : undefined,
      ),
    )
    .orderBy(asc(retainers.endsOn), asc(retainers.id))
    .limit(LIST_LIMIT);
}

/* ----------------------------------------------------------------- saving */

/**
 * Makes the retainer of a proposal that the client approves now, in the same transaction. Null when it has
 * nothing to bill each month. It bills nothing until someone activates it. Without a start the monthly
 * work starts on the day of the approval, `today`; without a number of months it has no end.
 */
export async function createRetainerFromProposal(
  tx: BusinessTx,
  { proposalVersionId, projectId, actor, today }: { proposalVersionId: string; projectId: string; actor: Actor; today: IsoDate },
): Promise<string | null> {
  const [existing] = await tx
    .select({ id: retainers.id })
    .from(retainers)
    .where(eq(retainers.proposalVersionId, proposalVersionId));
  if (existing) return existing.id;
  const [version] = await tx
    .select({ content: proposalVersions.contentJson, clientId: proposals.clientId, leadId: proposals.leadId })
    .from(proposalVersions)
    .innerJoin(proposals, eq(proposals.id, proposalVersions.proposalId))
    .where(eq(proposalVersions.id, proposalVersionId));
  if (!version) throw new Error('There is no such version of a proposal.');
  const { content, clientId, leadId } = version;
  const { monthly, title: name, model } = content;
  const lines: InvoiceLineInput[] = content.lines
    .filter(({ billing, amount }) => billing === 'bulanan' && amount > 0)
    .map(({ kind, unit, description, amount }) => ({ kind, unit, description, quantity: 1, unitPrice: amount, discount: 0 }));
  if (!monthly || lines.length === 0) return null;
  const startsOn = monthly.startsOn ?? today;
  const endsOn = monthly.months === null ? null : shiftDate(shiftDate(startsOn, { months: monthly.months }), { days: -1 });
  const [created] = await tx
    .insert(retainers)
    .values({ clientId, projectId, leadId, proposalVersionId, name, model, linesJson: lines, issueDay: monthly.issueDay, startsOn, endsOn })
    .returning({ id: retainers.id });
  await writeAudit(tx, { actor, action: 'retainer.create', entityType: 'retainer', entityId: created!.id });
  return created!.id;
}

/** The client is locked before its retainer. */
async function lockRetainer(
  tx: BusinessTx,
  id: string,
  expectedRevision: number | undefined,
): Promise<{ client: ClientRecord; retainer: RetainerRecord } | MutationFailure> {
  const found = isUuid(id) ? await findRetainer(tx, id) : null;
  if (!found) return NOT_FOUND;
  const client = await lockEditableClient(tx, found.clientId);
  if ('ok' in client) return client;
  const [retainer] = await tx.select().from(retainers).where(eq(retainers.id, id)).for('update');
  return retainer!.revision === expectedRevision ? { client, retainer: retainer! } : conflict(retainer!.revision);
}

/** Without `id` this makes one without a proposal, which waits too. A change counts from the next draft on. */
export async function saveRetainer(
  input: RetainerInput & { id?: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<RetainerRecord>> {
  const { id, expectedRevision, name, model, lines, issueDay, dueInDays, startsOn, endsOn } = input;
  const clientId = storedId(input.clientId);
  const projectId = storedId(input.projectId);
  const leadId = storedId(input.leadId);
  const values = { projectId, leadId, name, model, linesJson: lines, issueDay, dueInDays, startsOn, endsOn };
  return runMutation({
    actor,
    operationId,
    kind: 'retainer.save',
    input,
    run: async (tx) => {
      const locked = id === undefined ? null : await lockRetainer(tx, id, expectedRevision);
      if (locked && 'ok' in locked) return locked;
      const stored = locked?.retainer ?? null;
      if (!stored) {
        const client = await lockEditableClient(tx, clientId);
        if ('ok' in client) return client;
      } else {
        if (clientId !== stored.clientId) return refusal('client_fixed', 'clientId');
        if (stored.status === 'selesai') return refusal('retainer_ended');
        // The start decides which month comes next, and that is worked out when it is activated.
        if (stored.status === 'aktif' && changedFields(stored, { startsOn }).length > 0) return refusal('retainer_running', 'startsOn');
      }
      const start = startsOn === undefined ? stored?.startsOn : startsOn;
      const end = endsOn === undefined ? stored?.endsOn : endsOn;
      if (start && end && end < start) return refusal('ends_before_start', 'endsOn');
      if (invoiceTotals(lines).total === 0) return refusal('total_zero', 'lines');
      const links = await findLinks(tx, clientId, { projectId, leadId });
      if ('ok' in links) return links;
      if (!stored) {
        const [created] = await tx.insert(retainers).values({ ...values, clientId }).returning({ id: retainers.id });
        await writeAudit(tx, { actor, action: 'retainer.create', entityType: 'retainer', entityId: created!.id });
        return { entityId: created!.id };
      }
      await tx
        .update(retainers)
        .set({ ...values, revision: stored.revision + 1, updatedAt: new Date() })
        .where(eq(retainers.id, stored.id));
      const fields = changedFields(stored, values);
      await writeAudit(tx, { actor, action: 'retainer.update', entityType: 'retainer', entityId: stored.id, fields });
      return { entityId: stored.id };
    },
    load: findRetainer,
  });
}

const NEXT_STATUSES: Record<RetainerStatus, readonly RetainerStatus[]> = {
  menunggu: ['aktif', 'selesai'],
  aktif: ['jeda', 'selesai'],
  jeda: ['aktif', 'selesai'],
  selesai: [],
};

/**
 * The first month to bill once it is active: this month, the month it starts, or the one after its last
 * invoice, whichever is latest. So months of a pause are not billed, and no month twice.
 */
async function nextPeriodOf(tx: BusinessTx, { id, startsOn }: RetainerRecord, today: IsoDate): Promise<Period> {
  const [last] = await tx
    .select({ period: max(invoices.retainerPeriod) })
    .from(invoices)
    .where(and(eq(invoices.retainerId, id), ne(invoices.status, 'batal')));
  const candidates = [periodOf(today)];
  if (startsOn) candidates.push(periodOf(startsOn));
  if (last?.period) candidates.push(shiftPeriod(last.period, 1));
  return candidates.sort().at(-1)!;
}

export async function setRetainerStatus(
  id: string,
  status: RetainerStatus,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<RetainerRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'retainer.status',
    input: { id, status, expectedRevision },
    run: async (tx) => {
      const locked = await lockRetainer(tx, id, expectedRevision);
      if ('ok' in locked) return locked;
      const { retainer } = locked;
      if (retainer.status === 'selesai') return refusal('retainer_ended');
      if (!NEXT_STATUSES[retainer.status].includes(status)) return refusal('retainer_transition');
      const today = todayJakarta();
      let { nextPeriod } = retainer;
      if (status === 'aktif') {
        if (retainer.endsOn && retainer.endsOn < today) return refusal('retainer_ended');
        nextPeriod = await nextPeriodOf(tx, retainer, today);
      }
      await tx
        .update(retainers)
        .set({ status, nextPeriod, revision: retainer.revision + 1, updatedAt: new Date() })
        .where(eq(retainers.id, retainer.id));
      await writeAudit(tx, { actor, action: 'retainer.status', entityType: 'retainer', entityId: retainer.id, fields: ['status'] });
      return { entityId: retainer.id };
    },
    load: findRetainer,
  });
}

/* -------------------------------------------------------------- daily job */

const MAX_RETAINERS_PER_RUN = 100;
/** Someone who was away for longer gets the rest on the next run. */
const MAX_MONTHS_PER_RUN = 12;
/** As in `expireProposals`: a job that is given up after 8 seconds is not stopped. */
const GENERATE_FOR_MS = 5_000;
const LOCK_MS = 500;
const STATEMENT_MS = 2_500;
const LOCK_TIMEOUT = 'SQLSTATE 55P03';

/**
 * The day a month is billed, or null when the retainer is over by then. No day is before the start. A
 * month counts when the month of work that it stands for has begun by the end, also when the day of the
 * bill comes earlier than the day of the start: three months are billed three times, whatever the days.
 */
function billingDay({ issueDay, startsOn, endsOn }: RetainerRecord, period: Period): IsoDate | null {
  let day = clampDay(period, issueDay);
  if (startsOn && startsOn > day) day = startsOn;
  if (!endsOn) return day;
  const workStarts = startsOn ? clampDay(period, Number(startsOn.slice(8))) : day;
  return day <= endsOn && workStarts <= endsOn ? day : null;
}

/** Makes what is due of one retainer, while its client is held. */
async function generateFor(tx: BusinessTx, id: string, client: ClientRecord, today: IsoDate, actor: Actor) {
  const [retainer] = await tx.select().from(retainers).where(eq(retainers.id, id)).for('update');
  const counts = { created: 0, ended: 0 };
  if (!retainer || (retainer.status !== 'aktif' && retainer.status !== 'jeda')) return counts;
  let period = retainer.nextPeriod;
  let day: IsoDate | null = null;
  const isDue = () => {
    day = retainer.status === 'aktif' && period ? billingDay(retainer, period) : null;
    return day !== null && day <= today;
  };
  let left = MAX_MONTHS_PER_RUN;
  while (left > 0 && isDue()) {
    left -= 1;
    const [billed] = await tx
      .select({ id: invoices.id })
      .from(invoices)
      .where(and(eq(invoices.retainerId, id), eq(invoices.retainerPeriod, period!), ne(invoices.status, 'batal')));
    if (!billed) {
      const { clientId, projectId, leadId, model, linesJson, dueInDays } = retainer;
      await insertInvoiceDraft(
        tx,
        {
          clientId,
          projectId,
          leadId,
          retainerId: id,
          retainerPeriod: period,
          kind: 'retainer',
          model,
          locale: client.locale,
          issueOn: day,
          dueOn: shiftDate(day!, { days: dueInDays }),
        },
        linesJson,
        actor,
      );
      counts.created += 1;
    }
    period = shiftPeriod(period!, 1);
  }
  const hasEnded = retainer.endsOn !== null && retainer.endsOn < today && !isDue();
  if (period === retainer.nextPeriod && !hasEnded) return counts;
  await tx
    .update(retainers)
    .set({
      nextPeriod: period,
      ...(hasEnded && { status: 'selesai' as const }),
      revision: retainer.revision + 1,
      updatedAt: new Date(),
    })
    .where(eq(retainers.id, id));
  if (hasEnded) {
    counts.ended = 1;
    await writeAudit(tx, { actor, action: 'retainer.end', entityType: 'retainer', entityId: id, fields: ['status'] });
  }
  return counts;
}

/**
 * Makes the drafts of every month whose day has come, and ends retainers whose last day has passed. It
 * never issues one. The next month moves on in the same transaction, so it can run again, or twice at
 * once. A client that someone else holds is left for the next run, and one that fails does not stop the
 * others; the first error is thrown at the end.
 */
export async function generateRetainerDrafts(
  today: IsoDate,
  { limit = MAX_RETAINERS_PER_RUN, forMs = GENERATE_FOR_MS }: { limit?: number; forMs?: number } = {},
): Promise<{ created: number; ended: number }> {
  const stopAt = Date.now() + forMs;
  const db = getBusinessDb();
  const actor: Actor = { userId: null, label: 'sistem', correlationId: crypto.randomUUID() };
  // The day of the bill, as in `billingDay`, so what has to wait does not use up the limit.
  const firstDay = sql`(${retainers.nextPeriod} || '-01')::date`;
  const day = sql`greatest(${retainers.startsOn}, least(${firstDay} + ${retainers.issueDay} - 1, (${firstDay} + interval '1 month')::date - 1))`;
  const due = await db
    .select({ id: retainers.id, clientId: retainers.clientId })
    .from(retainers)
    .where(
      or(
        and(eq(retainers.status, 'aktif'), sql`${day} <= ${today}::date`),
        and(inArray(retainers.status, ['aktif', 'jeda']), lt(retainers.endsOn, today)),
      ),
    )
    .orderBy(asc(retainers.nextPeriod), asc(retainers.id))
    .limit(limit);

  const total = { created: 0, ended: 0 };
  const errors: unknown[] = [];
  for (const { id, clientId } of due) {
    if (Date.now() >= stopAt) break;
    try {
      const { created, ended } = await db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT set_config('lock_timeout', ${String(LOCK_MS)}, true), set_config('statement_timeout', ${String(STATEMENT_MS)}, true)`,
        );
        const client = await lockClient(tx, clientId);
        return generateFor(tx, id, client!, today, actor);
      });
      total.created += created;
      total.ended += ended;
    } catch (error) {
      if (errorName(error) !== LOCK_TIMEOUT) errors.push(error);
    }
  }
  if (errors.length > 0) throw errors[0];
  return total;
}
