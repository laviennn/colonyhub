import { and, arrayContains, asc, count, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import {
  canMoveLead,
  isClosedLeadStage,
  LEAD_SOURCES,
  OPEN_LEAD_STAGES,
  parseContact,
  periodRange,
  periodSchema,
  todayJakarta,
  type ClientStage,
  type LeadActivityInput,
  type LeadPatch,
  type LeadSource,
  type LeadStage,
  type OpenLeadStage,
  type Period,
  type QuickLeadInput,
  type UnitSlug,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import {
  changedFields,
  conflict,
  invalid,
  lockEditableClient,
  NOT_FOUND,
  provenClient,
  recordClientActivity,
  refuseOwner,
  storedId,
  type ClientRecord,
} from './client-lock';
import type { ClientListItem, LeadActivityRecord, LeadRecord } from './clients';
import { isUsableFilter, LIST_LIMIT, limitedList, matchesClient, type LimitedList } from './lists';
import {
  getBusinessDb,
  runMutation,
  writeAudit,
  type Actor,
  type BusinessTx,
  type MutationFailure,
  type MutationResult,
} from './runtime';
import { clientContacts, clients, leadActivities, leads } from './schema';

export type LeadListItem = LeadRecord & { clientName: string };

const isClosed = inArray(leads.stage, ['menang', 'kalah']);

/** Open leads first, the nearest follow-up on top, then the closed ones from the newest. */
export async function listLeads(
  filter: { stage?: LeadStage; source?: LeadSource; unit?: UnitSlug; ownerId?: string; q?: string } = {},
): Promise<LimitedList<LeadListItem>> {
  const { stage, source, unit, ownerId, q } = filter;
  if (!isUsableFilter({ ids: [ownerId] })) return limitedList<LeadListItem>([]);
  const rows = await getBusinessDb()
    .select({ lead: leads, clientName: clients.name })
    .from(leads)
    .innerJoin(clients, eq(clients.id, leads.clientId))
    .where(
      and(
        isNull(clients.anonymizedAt),
        stage ? eq(leads.stage, stage) : undefined,
        source ? eq(leads.source, source) : undefined,
        unit ? arrayContains(leads.units, [unit]) : undefined,
        ownerId ? eq(leads.ownerId, ownerId) : undefined,
        matchesClient(q, leads.title),
      ),
    )
    .orderBy(isClosed, desc(leads.closedAt), asc(leads.nextActionOn), desc(leads.receivedOn), asc(leads.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(rows.map(({ lead, clientName }) => ({ ...lead, clientName })));
}

/**
 * How far the leads received in these months came, for every source, also those without leads. A lead
 * counts in each step up to the furthest it reached, also when it was moved back or lost later. A won
 * lead counts in every step, even when it skipped some. Empty when a month is not a month.
 */
export async function leadSourceFunnel(range: {
  from: Period;
  to: Period;
}): Promise<{ source: LeadSource; masuk: number; konsultasi: number; proposal: number; menang: number }[]> {
  if (![range.from, range.to].every((period) => periodSchema.safeParse(period).success)) return [];
  const isWon = eq(leads.stage, 'menang');
  const reached = (step: OpenLeadStage) => {
    const stages = OPEN_LEAD_STAGES.slice(OPEN_LEAD_STAGES.indexOf(step));
    return sql<number>`count(*) filter (where ${or(isWon, inArray(leads.reachedStage, stages))})`.mapWith(Number);
  };
  const rows = await getBusinessDb()
    .select({
      source: leads.source,
      masuk: count(),
      konsultasi: reached('konsultasi'),
      proposal: reached('proposal'),
      menang: sql<number>`count(*) filter (where ${isWon})`.mapWith(Number),
    })
    .from(leads)
    .where(
      and(gte(leads.receivedOn, periodRange(range.from).start), lte(leads.receivedOn, periodRange(range.to).end)),
    )
    .groupBy(leads.source);
  return LEAD_SOURCES.map(
    (source) =>
      rows.find((row) => row.source === source) ?? { source, masuk: 0, konsultasi: 0, proposal: 0, menang: 0 },
  );
}

async function findLead(tx: Pick<BusinessTx, 'select'>, id: string): Promise<LeadRecord | null> {
  const [lead] = await tx.select().from(leads).where(eq(leads.id, id));
  return lead ?? null;
}

export type LeadDetail = LeadListItem & {
  contact: ClientListItem['primaryContact'];
  /** The newest first. */
  activities: LeadActivityRecord[];
};

export async function getLead(id: string): Promise<LeadDetail | null> {
  if (!isUuid(id)) return null;
  const db = getBusinessDb();
  const [[found], activities] = await Promise.all([
    db
      .select({
        lead: leads,
        clientName: clients.name,
        contact: {
          id: clientContacts.id,
          name: clientContacts.name,
          email: clientContacts.email,
          whatsappDigits: clientContacts.whatsappDigits,
        },
      })
      .from(leads)
      .innerJoin(clients, eq(clients.id, leads.clientId))
      .leftJoin(clientContacts, and(eq(clientContacts.clientId, clients.id), clientContacts.isPrimary))
      .where(eq(leads.id, id)),
    db
      .select()
      .from(leadActivities)
      .where(eq(leadActivities.leadId, id))
      .orderBy(desc(leadActivities.happenedOn), desc(leadActivities.createdAt)),
  ]);
  return found ? { ...found.lead, clientName: found.clientName, contact: found.contact, activities } : null;
}

/** The lead and its client, both locked, the client first. A lead never moves to another client. */
async function lockEditableLead(
  tx: BusinessTx,
  id: string,
): Promise<{ client: ClientRecord; lead: LeadRecord } | MutationFailure> {
  const found = isUuid(id) ? await findLead(tx, id) : null;
  if (!found) return NOT_FOUND;
  const client = await lockEditableClient(tx, found.clientId);
  if ('ok' in client) return client;
  const [lead] = await tx.select().from(leads).where(eq(leads.id, id)).for('no key update');
  return lead ? { client, lead } : NOT_FOUND;
}

/**
 * Stores a lead and, without `clientId`, the client and its primary contact. With `clientId` only the
 * lead is added: `clientName` and `contact` are not stored, whatever they say.
 */
export async function createQuickLead(
  input: QuickLeadInput,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<LeadRecord>> {
  const { source, sourceDetail, units, need, nextActionOn } = input;
  return runMutation({
    actor,
    operationId,
    kind: 'lead.create',
    input,
    run: async (tx) => {
      const today = todayJakarta();
      let clientId = input.clientId;
      if (clientId !== undefined) {
        const client = await lockEditableClient(tx, clientId);
        if ('ok' in client) return client;
        await recordClientActivity(tx, clientId, today);
      } else {
        const contact = parseContact(input.contact);
        if (!contact) return invalid('invalid_contact', 'Isi satu alamat email atau satu nomor WhatsApp.');
        const [client] = await tx
          .insert(clients)
          .values({
            name: input.clientName,
            kind: 'perusahaan',
            firstSource: source,
            firstSourceDetail: sourceDetail,
            lastActivityOn: today,
          })
          .returning({ id: clients.id });
        clientId = client!.id;
        const [primary] = await tx
          .insert(clientContacts)
          .values({ clientId, name: input.clientName, isPrimary: true, ...contact })
          .returning({ id: clientContacts.id });
        await writeAudit(tx, { actor, action: 'client.create', entityType: 'client', entityId: clientId });
        await writeAudit(tx, { actor, action: 'contact.create', entityType: 'contact', entityId: primary!.id });
      }
      const [lead] = await tx
        .insert(leads)
        .values({ clientId, title: need, source, sourceDetail, units, receivedOn: today, nextActionOn })
        .returning({ id: leads.id });
      await writeAudit(tx, { actor, action: 'lead.create', entityType: 'lead', entityId: lead!.id });
      return { entityId: lead!.id };
    },
    load: findLead,
  });
}

/** For what follows from a lead or an approval. The caller holds the client. */
export async function setClientStage(
  tx: BusinessTx,
  client: ClientRecord,
  stage: ClientStage,
  actor: Actor,
): Promise<void> {
  if (stage === client.stage) return;
  // The revision moves only here: an open client form would otherwise put the old stage back.
  await tx.update(clients).set({ stage, revision: client.revision + 1 }).where(eq(clients.id, client.id));
  await writeAudit(tx, {
    actor,
    action: 'client.update',
    entityType: 'client',
    entityId: client.id,
    fields: ['stage'],
  });
}

/** Call it after the lead has moved. A client that someone archived stays archived until it wins again. */
async function followLeadStage(
  tx: BusinessTx,
  client: ClientRecord,
  move: { from: LeadStage; to: LeadStage },
  actor: Actor,
): Promise<void> {
  await recordClientActivity(tx, client.id, todayJakarta());
  let stage = client.stage;
  if (move.to === 'menang') {
    stage = 'klien';
  } else if (move.from === 'menang' && stage === 'klien') {
    const [proven] = await tx
      .select({ id: clients.id })
      .from(clients)
      .where(and(eq(clients.id, client.id), provenClient()));
    if (!proven) stage = 'prospek';
  }
  await setClientStage(tx, client, stage, actor);
}

/** Closing a lead is not a step, so a mistaken win that is undone leaves no trace here. */
function furthestStage(reached: OpenLeadStage, stage: LeadStage): OpenLeadStage {
  const order: readonly LeadStage[] = OPEN_LEAD_STAGES;
  return OPEN_LEAD_STAGES[Math.max(order.indexOf(reached), order.indexOf(stage))]!;
}

/** Everything in the row of a lead that follows from its stage, except the reason why it was lost. */
function stageColumns(lead: LeadRecord, stage: LeadStage): Pick<LeadRecord, 'stage' | 'reachedStage' | 'closedAt'> {
  let { closedAt } = lead;
  if (stage !== lead.stage) closedAt = isClosedLeadStage(stage) ? new Date() : null;
  return { stage, reachedStage: furthestStage(lead.reachedStage, stage), closedAt };
}

/**
 * Moves the lead on because its proposal was sent or approved. An approval also wins a lead that someone
 * had marked as lost, by opening it again on the way: the client did say yes, and the numbers per source
 * must show it. Sending leaves a closed lead alone. False when the lead did not move. The caller holds
 * the client.
 */
export async function advanceLead(
  tx: BusinessTx,
  client: ClientRecord,
  leadId: string,
  to: 'proposal' | 'menang',
  actor: Actor,
): Promise<boolean> {
  const [lead] = await tx.select().from(leads).where(eq(leads.id, leadId)).for('no key update');
  if (!lead) return false;
  const isLostButWon = lead.stage === 'kalah' && to === 'menang';
  let moved = lead;
  for (const stage of isLostButWon ? (['dihubungi', 'menang'] as const) : [to]) {
    if (!canMoveLead(moved.stage, stage)) return false;
    moved = { ...moved, ...stageColumns(moved, stage), lostReason: null };
  }
  const { stage, reachedStage, closedAt, lostReason } = moved;
  const values = { stage, reachedStage, closedAt, lostReason };
  await tx
    .update(leads)
    .set({ ...values, revision: lead.revision + 1, updatedAt: new Date() })
    .where(eq(leads.id, lead.id));
  await writeAudit(tx, {
    actor,
    action: 'lead.update',
    entityType: 'lead',
    entityId: lead.id,
    fields: changedFields(lead, { stage, lostReason }),
  });
  await followLeadStage(tx, client, { from: lead.stage, to }, actor);
  return true;
}

export async function updateLead(
  id: string,
  patch: LeadPatch,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<LeadRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'lead.update',
    input: { id, patch, expectedRevision },
    run: async (tx) => {
      const locked = await lockEditableLead(tx, id);
      if ('ok' in locked) return locked;
      const { client, lead } = locked;
      if (lead.revision !== expectedRevision) return conflict(lead.revision);

      const stage = patch.stage ?? lead.stage;
      const isMoving = stage !== lead.stage;
      if (isMoving && !canMoveLead(lead.stage, stage)) {
        return invalid('invalid_stage_move', 'Prospek yang sudah ditutup hanya bisa dibuka lagi ke Dihubungi.');
      }
      if (stage !== 'kalah' && patch.lostReason !== undefined) {
        return invalid('lost_reason_not_allowed', 'Alasan kalah hanya untuk prospek yang kalah.');
      }
      const lostReason = stage === 'kalah' ? (patch.lostReason ?? lead.lostReason) : null;
      if (stage === 'kalah' && !lostReason) {
        return invalid('lost_reason_required', 'Tulis alasan prospek ini kalah.');
      }
      if (patch.receivedOn && patch.receivedOn > todayJakarta()) {
        return invalid('date_in_future', 'Tanggal masuk paling lambat hari ini.');
      }
      const ownerId = storedId(patch.ownerId);
      if (ownerId && ownerId !== lead.ownerId) {
        const refusal = await refuseOwner(tx, ownerId);
        if (refusal) return refusal;
      }

      const values = {
        title: patch.title,
        source: patch.source,
        sourceDetail: patch.sourceDetail,
        units: patch.units,
        stage,
        receivedOn: patch.receivedOn,
        nextAction: patch.nextAction,
        nextActionOn: patch.nextActionOn,
        ownerId,
        lostReason,
      };
      await tx
        .update(leads)
        .set({
          ...values,
          ...stageColumns(lead, stage),
          revision: lead.revision + 1,
          updatedAt: new Date(),
        })
        .where(eq(leads.id, lead.id));
      await writeAudit(tx, {
        actor,
        action: 'lead.update',
        entityType: 'lead',
        entityId: lead.id,
        fields: changedFields(lead, values),
      });
      if (isMoving) await followLeadStage(tx, client, { from: lead.stage, to: stage }, actor);
      return { entityId: lead.id };
    },
    load: findLead,
  });
}

/** Leaves the revision of the lead alone, so writing down a call never blocks someone's open form. */
export async function addLeadActivity(
  leadId: string,
  input: LeadActivityInput,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<LeadActivityRecord>> {
  const { happenedOn, channel, summary } = input;
  const createdBy = actor.userId;
  if (!createdBy) throw new Error('Only a signed-in user can record an activity.');
  return runMutation({
    actor,
    operationId,
    kind: 'lead.activity',
    input: { leadId, ...input },
    run: async (tx) => {
      const locked = await lockEditableLead(tx, leadId);
      if ('ok' in locked) return locked;
      // A date in the future would also keep the personal data longer than promised.
      if (happenedOn > todayJakarta()) {
        return invalid('date_in_future', 'Tanggal aktivitas paling lambat hari ini. Rencana ditulis di tindak lanjut.');
      }
      const [activity] = await tx
        .insert(leadActivities)
        .values({ leadId, happenedOn, channel, summary, createdBy })
        .returning({ id: leadActivities.id });
      await recordClientActivity(tx, locked.client.id, happenedOn);
      await writeAudit(tx, { actor, action: 'lead.activity', entityType: 'lead', entityId: locked.lead.id });
      return { entityId: activity!.id };
    },
    load: async (tx, id) => {
      const [activity] = await tx.select().from(leadActivities).where(eq(leadActivities.id, id));
      return activity ?? null;
    },
  });
}
