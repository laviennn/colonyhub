import { and, arrayContains, asc, desc, eq, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import {
  canMovePlacement,
  todayJakarta,
  type CampaignInput,
  type CampaignStatus,
  type KolInput,
  type KolPlatform,
  type KolStatus,
  type PlacementInput,
  type PlacementPayment,
  type PlacementStatus,
  type PlatformAccount,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import {
  changedFields,
  clearInputHashes,
  conflict,
  lockEditableClient,
  NOT_FOUND,
  recordClientActivity,
  storedId,
} from './client-lock';
import { FEE_EXPENSE_DESCRIPTION, recordFeeExpense } from './kol-fee-expense';
import { isUsableFilter, LIST_LIMIT, limitedList, matchesText, type LimitedList } from './lists';
import {
  getBusinessDb,
  runMutation,
  writeAudit,
  type Actor,
  type BusinessTx,
  type MutationFailure,
  type MutationResult,
} from './runtime';
import { clientProjects, clients, kolCampaigns, kolPlacements, kols } from './schema';
import { refuseProject, socialRefusal } from './social-shared';

/*
 * Creators and their campaigns. `rates`, `agreedFee`, `budget` and the sums of a campaign are money: see
 * money-access.ts. Email, WhatsApp and notes of a creator are in `KolRecord` only, which goes to people with
 * `kol:view`; lists and campaigns have the name and the accounts.
 *
 * Lock order: the client, the campaign, the creator, the placement. Whoever writes a placement holds its
 * creator, so nothing personal can be added to one that is being anonymized.
 */

export type KolRecord = typeof kols.$inferSelect;
export type CampaignRecord = typeof kolCampaigns.$inferSelect;
export type PlacementRecord = typeof kolPlacements.$inferSelect;

export type KolListItem = Pick<KolRecord, 'id' | 'name' | 'platforms' | 'niches' | 'city' | 'rates' | 'status' | 'revision'>;
export type KolDetail = {
  kol: KolRecord;
  /** The newest first. */
  placements: LimitedList<PlacementRecord & { campaignName: string; clientName: string }>;
};
export type KolDuplicate = { id: string; name: string; status: KolStatus; platform: KolPlatform; handle: string };

export type CampaignSummary = {
  /** Fees that are agreed on, the paid ones included. */
  agreed: number;
  paid: number;
  budget: number | null;
  /** Negative when more was agreed on than the budget: a warning, never a refusal. */
  remaining: number | null;
  /** Without the cancelled ones. */
  placements: number;
  live: number;
};
export type CampaignListItem = CampaignRecord & { clientName: string; projectName: string | null };
export type CampaignDetail = {
  campaign: CampaignRecord;
  clientName: string;
  projectName: string | null;
  summary: CampaignSummary;
  placements: LimitedList<PlacementRecord & { kolName: string; kolPlatforms: PlatformAccount[]; kolStatus: KolStatus }>;
};

/* --------------------------------------------------------------- creators */

/** Looks for `q` in the names, accounts and niches. Never in contacts or notes, which the list does not give. */
export async function listKols(
  filter: { q?: string; platform?: string; niche?: string; status?: KolStatus } = {},
): Promise<LimitedList<KolListItem>> {
  const { platform, niche, status } = filter;
  const q = filter.q?.trim().replace(/^@/, '');
  const accounts = sql`(select string_agg(account->>'platform' || ' ' || (account->>'handle'), ' ') from jsonb_array_elements(${kols.platforms}) account)`;
  const { id, name, platforms, niches, city, rates, revision } = kols;
  const rows = await getBusinessDb()
    .select({ id, name, platforms, niches, city, rates, status: kols.status, revision })
    .from(kols)
    .where(
      and(
        isNull(kols.anonymizedAt),
        status ? eq(kols.status, status) : undefined,
        platform ? sql`${kols.platforms} @> ${JSON.stringify([{ platform }])}::jsonb` : undefined,
        niche ? arrayContains(kols.niches, [niche.trim().toLowerCase()]) : undefined,
        matchesText(q, kols.name, accounts, sql`array_to_string(${kols.niches}, ' ')`),
      ),
    )
    .orderBy(sql`lower(${kols.name})`, asc(kols.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(rows);
}

export async function getKol(id: string): Promise<KolDetail | null> {
  if (!isUuid(id)) return null;
  const db = getBusinessDb();
  const kol = await findKol(db, id);
  if (!kol) return null;
  const placements = await db
    .select({ placement: kolPlacements, campaignName: kolCampaigns.name, clientName: clients.name })
    .from(kolPlacements)
    .innerJoin(kolCampaigns, eq(kolCampaigns.id, kolPlacements.campaignId))
    .innerJoin(clients, eq(clients.id, kolCampaigns.clientId))
    .where(eq(kolPlacements.kolId, id))
    .orderBy(desc(kolPlacements.createdAt), asc(kolPlacements.id))
    .limit(LIST_LIMIT + 1);
  return { kol, placements: limitedList(placements.map(({ placement, ...names }) => ({ ...placement, ...names }))) };
}

/** Other creators with one of these accounts, for a warning before saving. `handle` as `normalizeHandle` gives it. */
export async function findKolDuplicates(
  accounts: readonly Pick<PlatformAccount, 'platform' | 'handle'>[],
  { exceptId }: { exceptId?: string } = {},
): Promise<KolDuplicate[]> {
  if (accounts.length === 0 || !isUsableFilter({ ids: [exceptId] })) return [];
  const isSame = accounts.map(
    ({ platform, handle }) => sql`${kols.platforms} @> ${JSON.stringify([{ platform, handle }])}::jsonb`,
  );
  const rows = await getBusinessDb()
    .select({ id: kols.id, name: kols.name, status: kols.status, platforms: kols.platforms })
    .from(kols)
    .where(and(or(...isSame), isNull(kols.anonymizedAt), exceptId ? ne(kols.id, exceptId) : undefined))
    .orderBy(asc(kols.name), asc(kols.id))
    .limit(20);
  return rows.flatMap(({ platforms, ...kol }) =>
    accounts
      .filter(({ platform, handle }) => platforms.some((own) => own.platform === platform && own.handle === handle))
      .map(({ platform, handle }) => ({ ...kol, platform, handle })),
  );
}

async function findKol(tx: Pick<BusinessTx, 'select'>, id: string): Promise<KolRecord | null> {
  const [kol] = await tx.select().from(kols).where(eq(kols.id, id));
  return kol ?? null;
}

async function lockKol(tx: BusinessTx, id: string): Promise<KolRecord | null> {
  if (!isUuid(id)) return null;
  const [kol] = await tx.select().from(kols).where(eq(kols.id, id)).for('no key update');
  return kol ?? null;
}

async function lockEditableKol(tx: BusinessTx, id: string, expectedRevision: number | undefined): Promise<KolRecord | MutationFailure> {
  const kol = await lockKol(tx, id);
  if (!kol) return NOT_FOUND;
  if (kol.anonymizedAt) return socialRefusal('kol_anonymized');
  return kol.revision === expectedRevision ? kol : conflict(kol.revision);
}

const isFailure = (outcome: object): outcome is MutationFailure => 'ok' in outcome;

/** Without `rates` the stored ones stay, so someone without `finance:view` can save the rest. */
export async function saveKol(
  input: KolInput & { id?: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<KolRecord>> {
  const { id, expectedRevision, name, platforms, niches, city, email, whatsappDigits, rates, notes, status } = input;
  const values = { name, platforms, niches, city, email, whatsappDigits, rates, notes, status };
  return runMutation({
    actor,
    operationId,
    kind: 'kol.save',
    input,
    run: async (tx) => {
      const stored = id === undefined ? null : await lockEditableKol(tx, id, expectedRevision);
      if (stored && isFailure(stored)) return stored;
      // It has a permission of its own.
      if (status === 'arsip' && stored?.status !== 'arsip') return socialRefusal('archive_separately', 'status');
      if (!stored) {
        const [created] = await tx.insert(kols).values(values).returning({ id: kols.id });
        const entityId = created!.id;
        await writeAudit(tx, { actor, action: 'kol.create', entityType: 'kol', entityId });
        return { entityId };
      }
      await tx
        .update(kols)
        .set({ ...values, revision: stored.revision + 1, updatedAt: new Date() })
        .where(eq(kols.id, stored.id));
      const fields = changedFields(stored, values);
      await writeAudit(tx, { actor, action: 'kol.update', entityType: 'kol', entityId: stored.id, fields });
      return { entityId: stored.id };
    },
    load: findKol,
  });
}

/** Gets no new work. `saveKol` with the status `aktif` brings the creator back. */
export async function archiveKol(
  id: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<KolRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'kol.archive',
    input: { id, expectedRevision },
    run: async (tx) => {
      const kol = await lockEditableKol(tx, id, expectedRevision);
      if (isFailure(kol)) return kol;
      await tx.update(kols).set({ status: 'arsip', revision: kol.revision + 1, updatedAt: new Date() }).where(eq(kols.id, kol.id));
      await writeAudit(tx, { actor, action: 'kol.archive', entityType: 'kol', entityId: kol.id, fields: ['status'] });
      return { entityId: kol.id };
    },
    load: findKol,
  });
}

/**
 * Removes who the creator is, for good: name, accounts with their followers, contacts, city, notes and the
 * links to posts. Niches, rates, results and fees stay. Asking again succeeds and changes nothing. Refused
 * while there is an offer or work that is not finished and paid.
 */
export async function anonymizeKol(id: string, actor: Actor, operationId: string): Promise<MutationResult<{ kolId: string }>> {
  return runMutation({
    actor,
    operationId,
    kind: 'kol.anonymize',
    input: { id },
    run: async (tx) => {
      const kol = await lockKol(tx, id);
      if (!kol) return NOT_FOUND;
      if (kol.anonymizedAt) return { entityId: kol.id };
      const ofKol = eq(kolPlacements.kolId, kol.id);
      const placements = await tx
        .select({ id: kolPlacements.id, status: kolPlacements.status, agreedFee: kolPlacements.agreedFee })
        .from(kolPlacements)
        .where(ofKol)
        .orderBy(asc(kolPlacements.id))
        .for('no key update');
      const isActive = placements.some(
        ({ status, agreedFee }) =>
          status === 'ditawarkan' || status === 'disepakati' || (status === 'tayang' && agreedFee !== null && agreedFee > 0),
      );
      if (isActive) return socialRefusal('kol_has_active_work');
      const now = new Date();
      await tx
        .update(kols)
        .set({
          name: 'Kreator terhapus',
          platforms: [],
          city: null,
          email: null,
          whatsappDigits: null,
          notes: null,
          status: 'arsip',
          anonymizedAt: now,
          revision: kol.revision + 1,
          updatedAt: now,
        })
        .where(eq(kols.id, kol.id));
      await tx
        .update(kolPlacements)
        .set({ postUrl: null, revision: sql`${kolPlacements.revision} + 1`, updatedAt: now })
        .where(ofKol);
      await clearInputHashes(tx, [kol.id, ...placements.map((placement) => placement.id)]);
      await writeAudit(tx, { actor, action: 'kol.anonymize', entityType: 'kol', entityId: kol.id });
      return { entityId: kol.id };
    },
    load: async (_tx, kolId) => ({ kolId }),
  });
}

/* -------------------------------------------------------------- campaigns */

const selectCampaigns = (db: Pick<BusinessTx, 'select'>) =>
  db
    .select({ campaign: kolCampaigns, clientName: clients.name, projectName: clientProjects.name })
    .from(kolCampaigns)
    .innerJoin(clients, eq(clients.id, kolCampaigns.clientId))
    .leftJoin(clientProjects, eq(clientProjects.id, kolCampaigns.projectId));

/** The latest first. `q` is looked for in the names of the campaign and its client only. */
export async function listCampaigns(
  filter: { q?: string; clientId?: string; status?: CampaignStatus } = {},
): Promise<LimitedList<CampaignListItem>> {
  const { q, clientId, status } = filter;
  if (!isUsableFilter({ ids: [clientId] })) return limitedList<CampaignListItem>([]);
  const rows = await selectCampaigns(getBusinessDb())
    .where(
      and(
        isNull(clients.anonymizedAt),
        clientId ? eq(kolCampaigns.clientId, clientId) : undefined,
        status ? eq(kolCampaigns.status, status) : undefined,
        matchesText(q, kolCampaigns.name, clients.name),
      ),
    )
    .orderBy(sql`${kolCampaigns.startsOn} desc nulls first`, desc(kolCampaigns.createdAt), asc(kolCampaigns.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(rows.map(({ campaign, ...names }) => ({ ...campaign, ...names })));
}

export async function getCampaign(id: string): Promise<CampaignDetail | null> {
  if (!isUuid(id)) return null;
  const db = getBusinessDb();
  const [found] = await selectCampaigns(db).where(eq(kolCampaigns.id, id));
  if (!found) return null;
  const [summary, placements] = await Promise.all([
    campaignSummary(id),
    db
      .select({ placement: kolPlacements, kolName: kols.name, kolPlatforms: kols.platforms, kolStatus: kols.status })
      .from(kolPlacements)
      .innerJoin(kols, eq(kols.id, kolPlacements.kolId))
      .where(eq(kolPlacements.campaignId, id))
      .orderBy(asc(kolPlacements.dueOn), asc(kols.name), asc(kolPlacements.id))
      .limit(LIST_LIMIT + 1),
  ]);
  return {
    ...found,
    summary: summary!,
    placements: limitedList(placements.map(({ placement, ...kol }) => ({ ...placement, ...kol }))),
  };
}

/** Null when there is no such campaign. */
export async function campaignSummary(id: string): Promise<CampaignSummary | null> {
  if (!isUuid(id)) return null;
  const { status, agreedFee } = kolPlacements;
  const feesOf = (statuses: SQL) => sql<number>`coalesce(sum(${agreedFee}) filter (where ${statuses}), 0)`.mapWith(Number);
  const countOf = (statuses: SQL) => sql<number>`(count(*) filter (where ${statuses}))::int`;
  const [found] = await getBusinessDb()
    .select({
      budget: kolCampaigns.budget,
      agreed: feesOf(inArray(status, ['disepakati', 'tayang', 'dibayar'])),
      paid: feesOf(eq(status, 'dibayar')),
      placements: countOf(ne(status, 'batal')),
      live: countOf(inArray(status, ['tayang', 'dibayar'])),
    })
    .from(kolCampaigns)
    .leftJoin(kolPlacements, eq(kolPlacements.campaignId, kolCampaigns.id))
    .where(eq(kolCampaigns.id, id))
    .groupBy(kolCampaigns.id);
  if (!found) return null;
  return { ...found, remaining: found.budget === null ? null : found.budget - found.agreed };
}

async function findCampaign(tx: Pick<BusinessTx, 'select'>, id: string): Promise<CampaignRecord | null> {
  const [campaign] = await tx.select().from(kolCampaigns).where(eq(kolCampaigns.id, id));
  return campaign ?? null;
}

/** The campaign, locked after its client. */
async function lockCampaign(tx: BusinessTx, id: string): Promise<CampaignRecord | MutationFailure> {
  const found = isUuid(id) ? await findCampaign(tx, id) : null;
  if (!found) return NOT_FOUND;
  const client = await lockEditableClient(tx, found.clientId);
  if ('ok' in client) return client;
  const [campaign] = await tx.select().from(kolCampaigns).where(eq(kolCampaigns.id, found.id)).for('no key update');
  return campaign ?? NOT_FOUND;
}

async function hasPaidFee(tx: BusinessTx, campaignId: string): Promise<boolean> {
  const [paid] = await tx
    .select({ id: kolPlacements.id })
    .from(kolPlacements)
    .where(and(eq(kolPlacements.campaignId, campaignId), eq(kolPlacements.status, 'dibayar')))
    .limit(1);
  return paid !== undefined;
}

/** Without `budget` the stored one stays. A campaign never moves to another client. */
export async function saveCampaign(
  input: CampaignInput & { id?: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<CampaignRecord>> {
  const { id, expectedRevision, name, brief, startsOn, endsOn, budget, fund, status } = input;
  const clientId = storedId(input.clientId);
  const projectId = storedId(input.projectId);
  const values = { projectId, name, brief, startsOn, endsOn, budget, fund, status };
  return runMutation({
    actor,
    operationId,
    kind: 'kol_campaign.save',
    input,
    run: async (tx) => {
      const stored = id === undefined ? null : await lockCampaign(tx, id);
      if (stored && isFailure(stored)) return stored;
      if (stored && stored.revision !== expectedRevision) return conflict(stored.revision);
      if (stored && stored.clientId !== clientId) return socialRefusal('client_fixed', 'clientId');
      if (!stored) {
        const client = await lockEditableClient(tx, clientId);
        if ('ok' in client) return client;
      }
      const starts = startsOn === undefined ? stored?.startsOn : startsOn;
      const ends = endsOn === undefined ? stored?.endsOn : endsOn;
      if (starts && ends && ends < starts) return socialRefusal('ends_before_start', 'endsOn');
      if (projectId && projectId !== stored?.projectId) {
        const refused = await refuseProject(tx, clientId, projectId);
        if (refused) return refused;
      }
      if (!stored) {
        const [created] = await tx.insert(kolCampaigns).values({ ...values, clientId }).returning({ id: kolCampaigns.id });
        const entityId = created!.id;
        await writeAudit(tx, { actor, action: 'kol_campaign.create', entityType: 'kol_campaign', entityId });
        await recordClientActivity(tx, clientId, todayJakarta());
        return { entityId };
      }
      // The expenses that were made already have the old ones.
      const movesMoney = changedFields(stored, { fund, projectId }).length > 0;
      if (movesMoney && (await hasPaidFee(tx, stored.id))) return socialRefusal('campaign_has_payments');
      await tx
        .update(kolCampaigns)
        .set({ ...values, revision: stored.revision + 1, updatedAt: new Date() })
        .where(eq(kolCampaigns.id, stored.id));
      const fields = changedFields(stored, values);
      await writeAudit(tx, { actor, action: 'kol_campaign.update', entityType: 'kol_campaign', entityId: stored.id, fields });
      return { entityId: stored.id };
    },
    load: findCampaign,
  });
}

/* ------------------------------------------------------------- placements */

async function findPlacement(tx: Pick<BusinessTx, 'select'>, id: string): Promise<PlacementRecord | null> {
  const [placement] = await tx.select().from(kolPlacements).where(eq(kolPlacements.id, id));
  return placement ?? null;
}

type LockedPlacement = { campaign: CampaignRecord; kol: KolRecord; placement: PlacementRecord };

/**
 * The placement, locked after its client, its campaign and its creator. `nextKolId` is locked together with
 * that one, in the order of their ids, so two swaps never wait for each other.
 */
async function lockPlacement(
  tx: BusinessTx,
  id: string,
  expectedRevision: number | undefined,
  nextKolId?: string,
): Promise<LockedPlacement | MutationFailure> {
  const found = isUuid(id) ? await findPlacement(tx, id) : null;
  if (!found) return NOT_FOUND;
  const campaign = await lockCampaign(tx, found.campaignId);
  if (isFailure(campaign)) return campaign;
  // Only who holds the campaign changes the creator, and this may have waited for that.
  const kolId = (await findPlacement(tx, id))!.kolId;
  const kolIds = [kolId, ...(nextKolId && isUuid(nextKolId) ? [nextKolId] : [])];
  const locked = await tx.select().from(kols).where(inArray(kols.id, kolIds)).orderBy(asc(kols.id)).for('no key update');
  const kol = locked.find((row) => row.id === kolId)!;
  const [placement] = await tx.select().from(kolPlacements).where(eq(kolPlacements.id, found.id)).for('no key update');
  if (!placement) return NOT_FOUND;
  return placement.revision === expectedRevision ? { campaign, kol, placement } : conflict(placement.revision);
}

/** Null when this creator can get work. The caller locks them. */
function refuseCreator(kol: KolRecord | null): MutationFailure | null {
  if (!kol || kol.anonymizedAt) return socialRefusal('kol_not_found', 'kolId');
  return kol.status === 'aktif' ? null : socialRefusal('kol_archived', 'kolId');
}

/**
 * Stores what a creator does in a campaign, and moves it along. Paying is `payPlacement`. Once the fee is
 * paid only the results, the date, the link and the description can still change. Without `agreedFee` the
 * stored one stays.
 */
export async function savePlacement(
  input: PlacementInput & { id?: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<PlacementRecord>> {
  const { id, expectedRevision, deliverable, agreedFee, status, dueOn, postUrl, results } = input;
  const campaignId = storedId(input.campaignId);
  const kolId = storedId(input.kolId);
  const values = { kolId, deliverable, agreedFee, status, dueOn, postUrl, results };
  return runMutation({
    actor,
    operationId,
    kind: 'kol_placement.save',
    input,
    run: async (tx) => {
      const locked = id === undefined ? null : await lockPlacement(tx, id, expectedRevision, kolId);
      if (locked && isFailure(locked)) return locked;
      const stored = locked?.placement ?? null;
      if (stored && stored.campaignId !== campaignId) return NOT_FOUND;
      if (!stored) {
        const campaign = await lockCampaign(tx, campaignId);
        if (isFailure(campaign)) return campaign;
        if (campaign.status === 'selesai' || campaign.status === 'batal') return socialRefusal('campaign_closed');
      }
      const from: PlacementStatus = stored?.status ?? 'ditawarkan';
      const to = status ?? from;
      if (kolId !== stored?.kolId) {
        if (stored && from !== 'ditawarkan') return socialRefusal(from === 'dibayar' ? 'placement_paid' : 'kol_fixed', 'kolId');
        const refused = refuseCreator(await lockKol(tx, kolId));
        if (refused) return refused;
      } else if (locked?.kol.anonymizedAt) {
        return socialRefusal('kol_anonymized');
      }
      const fee = agreedFee === undefined ? (stored?.agreedFee ?? null) : agreedFee;
      if (from === 'dibayar' && (to !== from || fee !== stored?.agreedFee)) return socialRefusal('placement_paid');
      if (to !== from) {
        if (to === 'dibayar') return socialRefusal('pay_separately', 'status');
        // Work that was agreed on before it was written down here can start at any step but the last.
        if (stored && !canMovePlacement(from, to)) return socialRefusal('placement_move_unavailable', 'status');
      }
      if (fee === null && to !== 'ditawarkan' && to !== 'batal') return socialRefusal('fee_required', 'agreedFee');

      if (!stored) {
        const [created] = await tx.insert(kolPlacements).values({ ...values, campaignId }).returning({ id: kolPlacements.id });
        const entityId = created!.id;
        await writeAudit(tx, { actor, action: 'kol_placement.create', entityType: 'kol_placement', entityId });
        return { entityId };
      }
      await tx
        .update(kolPlacements)
        .set({ ...values, revision: stored.revision + 1, updatedAt: new Date() })
        .where(eq(kolPlacements.id, stored.id));
      const fields = changedFields(stored, values);
      await writeAudit(tx, { actor, action: 'kol_placement.update', entityType: 'kol_placement', entityId: stored.id, fields });
      return { entityId: stored.id };
    },
    load: findPlacement,
  });
}

/**
 * Pays the whole fee: one expense and the status `dibayar`, together or not at all. The route asks for
 * `kol:edit` and `finance:create`. `recordFeeExpense` refuses until Finance is connected.
 */
export async function payPlacement(
  id: string,
  input: PlacementPayment,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<PlacementRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'kol_placement.pay',
    input: { ...input, id, expectedRevision },
    run: async (tx) => {
      const locked = await lockPlacement(tx, id, expectedRevision);
      if (isFailure(locked)) return locked;
      const { campaign, placement } = locked;
      if (placement.status === 'dibayar') return socialRefusal('placement_paid');
      if (!canMovePlacement(placement.status, 'dibayar')) return socialRefusal('placement_move_unavailable');
      if (!placement.agreedFee) return socialRefusal('nothing_to_pay');
      const expense = await recordFeeExpense(
        tx,
        {
          spentOn: input.spentOn,
          categoryKey: 'kol',
          description: FEE_EXPENSE_DESCRIPTION,
          amount: placement.agreedFee,
          fund: campaign.fund,
          clientId: campaign.clientId,
          projectId: campaign.projectId,
          proofFileId: input.proofFileId,
        },
        actor,
      );
      if ('ok' in expense) return expense;
      await tx
        .update(kolPlacements)
        .set({ status: 'dibayar', expenseId: expense.entityId, revision: placement.revision + 1, updatedAt: new Date() })
        .where(eq(kolPlacements.id, placement.id));
      await writeAudit(tx, { actor, action: 'kol_placement.pay', entityType: 'kol_placement', entityId: placement.id, fields: ['status'] });
      return { entityId: placement.id };
    },
    load: findPlacement,
  });
}

/**
 * Puts a fee back to `tayang` because its expense is cancelled, in that transaction. The caller, Finance,
 * holds the client of the expense. It does nothing for an expense that paid no fee.
 */
export async function undoPlacementPayment(tx: BusinessTx, expenseId: string, actor: Actor): Promise<void> {
  const [undone] = await tx
    .update(kolPlacements)
    .set({ status: 'tayang', expenseId: null, revision: sql`${kolPlacements.revision} + 1`, updatedAt: new Date() })
    .where(eq(kolPlacements.expenseId, expenseId))
    .returning({ id: kolPlacements.id });
  if (!undone) return;
  await writeAudit(tx, { actor, action: 'kol_placement.unpay', entityType: 'kol_placement', entityId: undone.id, fields: ['status'] });
}

/** Null when Finance may replace this expense. The amount of a fee belongs to its placement. */
export async function refuseFeeExpenseChange(tx: BusinessTx, expenseId: string): Promise<MutationFailure | null> {
  const [linked] = await tx.select({ id: kolPlacements.id }).from(kolPlacements).where(eq(kolPlacements.expenseId, expenseId));
  return linked ? socialRefusal('linked_to_kol') : null;
}
