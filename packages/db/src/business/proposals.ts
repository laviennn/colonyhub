import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import {
  endOfDayJakarta,
  MAIN_ITEM,
  PROPOSAL_MESSAGES,
  proposalDraftSchema,
  proposalTotals,
  todayJakarta,
  validateProposalForSend,
  z,
  type IsoDate,
  type ProposalInput,
  type ProposalSnapshot,
  type ProposalStatus,
  type ReviewDecision,
  type ReviewRevokeReason,
  type ReviewState,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { users } from '../schema';
import { canonicalJson, contentHash } from './canonical-json';
import {
  conflict,
  invalid,
  lockClient,
  lockEditableClient,
  NOT_FOUND,
  recordClientActivity,
  storedId,
  type ClientRecord,
} from './client-lock';
import { advanceLead, setClientStage } from './leads';
import { isUsableFilter, LIST_LIMIT, limitedList, matchesText, type LimitedList } from './lists';
import { nextDocumentNumber } from './profile';
import { createProjectFromProposal } from './projects';
import { createRetainerFromProposal } from './retainers';
import { createReviewLink, hasExpired, replaceReviewLinks, reviewState, type ReviewKindRules } from './review-links';
import {
  getBusinessDb,
  runMutation,
  writeAudit,
  type Actor,
  type BusinessTx,
  type MutationFailure,
  type MutationResult,
} from './runtime';
import { clients, leads, proposals, proposalVersions, reviewDecisions, reviewLinks } from './schema';
import { errorName } from './worker-runs';

export type ProposalRecord = typeof proposals.$inferSelect;

export type ProposalListItem = Pick<
  ProposalRecord,
  'id' | 'clientId' | 'leadId' | 'number' | 'title' | 'model' | 'status' | 'currentVersion' | 'validUntil' | 'revision' | 'updatedAt'
> & {
  clientName: string;
  /** Of the draft as it is now, which can differ from what was sent. */
  onceTotal: number;
  monthlyTotal: number;
};

export type ProposalDetail = {
  proposal: ProposalRecord;
  clientName: string;
  /** What was sent, the newest first. */
  versions: { versionNo: number; onceTotal: number; monthlyTotal: number; sentAt: Date; sentByName: string }[];
  /** The newest first. */
  links: {
    id: string;
    versionNo: number;
    state: ReviewState;
    expiresAt: Date;
    revokedAt: Date | null;
    revokeReason: ReviewRevokeReason | null;
    firstOpenedAt: Date | null;
    createdAt: Date;
    decisions: { decision: ReviewDecision; note: string | null; decidedByName: string; decidedAt: Date }[];
  }[];
};

/* ---------------------------------------------------------------- reading */

/** What changed last on top. The drafts themselves are only in `getProposal`. */
export async function listProposals(
  filter: { status?: ProposalStatus; clientId?: string; q?: string } = {},
): Promise<LimitedList<ProposalListItem>> {
  const { status, clientId, q } = filter;
  if (!isUsableFilter({ ids: [clientId] })) return limitedList<ProposalListItem>([]);
  const rows = await getBusinessDb()
    .select({
      id: proposals.id,
      clientId: proposals.clientId,
      leadId: proposals.leadId,
      number: proposals.number,
      title: proposals.title,
      model: proposals.model,
      status: proposals.status,
      currentVersion: proposals.currentVersion,
      validUntil: proposals.validUntil,
      revision: proposals.revision,
      updatedAt: proposals.updatedAt,
      clientName: clients.name,
      lines: sql<ProposalRecord['draftJson']['lines']>`${proposals.draftJson}->'lines'`,
    })
    .from(proposals)
    .innerJoin(clients, eq(clients.id, proposals.clientId))
    .where(
      and(
        isNull(clients.anonymizedAt),
        status ? eq(proposals.status, status) : undefined,
        clientId ? eq(proposals.clientId, clientId) : undefined,
        // Never the contacts: who may see proposals may not see those.
        matchesText(q, clients.name, proposals.title, proposals.number),
      ),
    )
    .orderBy(desc(proposals.updatedAt), asc(proposals.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(
    rows.map(({ lines, ...item }) => {
      const { once, monthly } = proposalTotals({ lines });
      return { ...item, onceTotal: once, monthlyTotal: monthly };
    }),
  );
}

export async function getProposal(id: string): Promise<ProposalDetail | null> {
  if (!isUuid(id)) return null;
  const db = getBusinessDb();
  const ofProposal = and(eq(reviewLinks.kind, 'proposal'), eq(reviewLinks.targetId, id));
  const [[found], versions, links, decisions] = await Promise.all([
    db
      .select({ proposal: proposals, clientName: clients.name })
      .from(proposals)
      .innerJoin(clients, eq(clients.id, proposals.clientId))
      .where(eq(proposals.id, id)),
    db
      .select({
        versionNo: proposalVersions.versionNo,
        onceTotal: proposalVersions.onceTotal,
        monthlyTotal: proposalVersions.monthlyTotal,
        sentAt: proposalVersions.sentAt,
        sentByName: users.displayName,
      })
      .from(proposalVersions)
      .innerJoin(users, eq(users.id, proposalVersions.sentBy))
      .where(eq(proposalVersions.proposalId, id))
      .orderBy(desc(proposalVersions.versionNo)),
    db
      .select({
        id: reviewLinks.id,
        versionNo: sql<number>`(${reviewLinks.snapshotJson}->>'versionNo')::int`,
        expiresAt: reviewLinks.expiresAt,
        revokedAt: reviewLinks.revokedAt,
        revokeReason: reviewLinks.revokeReason,
        firstOpenedAt: reviewLinks.firstOpenedAt,
        createdAt: reviewLinks.createdAt,
      })
      .from(reviewLinks)
      .where(ofProposal)
      .orderBy(desc(reviewLinks.createdAt)),
    db
      .select()
      .from(reviewDecisions)
      .where(inArray(reviewDecisions.linkId, db.select({ id: reviewLinks.id }).from(reviewLinks).where(ofProposal))),
  ]);
  if (!found) return null;
  const now = new Date();
  return {
    ...found,
    versions,
    links: links.map((link) => {
      const its = decisions.filter(({ linkId }) => linkId === link.id);
      return {
        ...link,
        state: reviewState(link, its, now),
        decisions: its.map(({ decision, note, decidedByName, decidedAt }) => ({ decision, note, decidedByName, decidedAt })),
      };
    }),
  };
}

export type SentVersion = {
  snapshot: ProposalSnapshot;
  /** Only when the client approved this version. */
  approval: { name: string; decidedAt: Date } | null;
};

/**
 * One version as the client got it, for print. The content comes from the version. The name of the
 * client and the last day come from its link, which nobody changes either, also not `anonymizeClient`.
 */
export async function getSentVersion(proposalId: string, versionNo: number): Promise<SentVersion | null> {
  if (!isUuid(proposalId)) return null;
  const [found] = await getBusinessDb()
    .select({
      content: proposalVersions.contentJson,
      link: reviewLinks.snapshotJson,
      name: reviewDecisions.decidedByName,
      decidedAt: reviewDecisions.decidedAt,
    })
    .from(proposalVersions)
    .innerJoin(
      reviewLinks,
      and(
        eq(reviewLinks.kind, 'proposal'),
        eq(reviewLinks.targetId, proposalVersions.proposalId),
        sql`(${reviewLinks.snapshotJson}->>'versionNo')::int = ${proposalVersions.versionNo}`,
      ),
    )
    .leftJoin(reviewDecisions, and(eq(reviewDecisions.linkId, reviewLinks.id), eq(reviewDecisions.decision, 'setuju')))
    .where(and(eq(proposalVersions.proposalId, proposalId), eq(proposalVersions.versionNo, versionNo)));
  if (!found) return null;
  const { content, link, name, decidedAt } = found;
  return {
    snapshot: { ...(link as ProposalSnapshot), content },
    approval: name !== null && decidedAt !== null ? { name, decidedAt } : null,
  };
}

/* ---------------------------------------------------------------- writing */

async function findProposal(tx: Pick<BusinessTx, 'select'>, id: string): Promise<ProposalRecord | null> {
  const [proposal] = await tx.select().from(proposals).where(eq(proposals.id, id));
  return proposal ?? null;
}

async function lockProposal(tx: BusinessTx, id: string): Promise<ProposalRecord | null> {
  const [proposal] = await tx.select().from(proposals).where(eq(proposals.id, id)).for('no key update');
  return proposal ?? null;
}

/** The proposal and its client, both locked, the client first. A proposal never moves to another client. */
async function lockEditableProposal(
  tx: BusinessTx,
  id: string,
  expectedRevision: number | undefined,
): Promise<{ client: ClientRecord; proposal: ProposalRecord } | MutationFailure> {
  const found = isUuid(id) ? await findProposal(tx, id) : null;
  if (!found) return NOT_FOUND;
  const client = await lockEditableClient(tx, found.clientId);
  if ('ok' in client) return client;
  const proposal = await lockProposal(tx, found.id);
  if (!proposal) return NOT_FOUND;
  return proposal.revision === expectedRevision ? { client, proposal } : conflict(proposal.revision);
}

/**
 * Without `id` this makes a draft. With `id` it replaces the content, and what was sent becomes a draft
 * again: the link of the client is closed for good, and the next sending makes a new version. What the
 * client approved, and what was cancelled, is final.
 */
export async function saveProposal(
  input: ProposalInput & { id?: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProposalRecord>> {
  const { id, draft, validUntil, expectedRevision } = input;
  const clientId = storedId(input.clientId);
  const leadId = storedId(input.leadId);
  const values = { leadId, title: draft.title, model: draft.model, locale: draft.locale, draftJson: draft, validUntil };
  return runMutation({
    actor,
    operationId,
    kind: 'proposal.save',
    input,
    run: async (tx) => {
      let stored: ProposalRecord | null = null;
      if (id === undefined) {
        const client = await lockEditableClient(tx, clientId);
        if ('ok' in client) return client;
      } else {
        const locked = await lockEditableProposal(tx, id, expectedRevision);
        if ('ok' in locked) return locked;
        stored = locked.proposal;
        if (stored.clientId !== clientId) {
          return invalid('client_fixed', 'The client of a proposal cannot be changed. Create a new proposal for another client.');
        }
        if (stored.status === 'disetujui' || stored.status === 'dibatalkan') {
          return invalid(
            'proposal_final',
            'An approved or cancelled proposal cannot be changed. Create a new proposal for the changes.',
          );
        }
      }
      if (leadId !== null) {
        const [lead] = await tx
          .select({ id: leads.id })
          .from(leads)
          .where(and(eq(leads.id, leadId), eq(leads.clientId, clientId)));
        if (!lead) return invalid('lead_not_found', 'This lead does not belong to the chosen client.');
      }

      if (!stored) {
        const [created] = await tx.insert(proposals).values({ clientId, ...values }).returning({ id: proposals.id });
        await recordClientActivity(tx, clientId, todayJakarta());
        await writeAudit(tx, { actor, action: 'proposal.create', entityType: 'proposal', entityId: created!.id });
        return { entityId: created!.id };
      }
      const fields = [
        // Compared as canonical text: Postgres gives the keys of a draft back in an order of its own.
        ...(canonicalJson(stored.draftJson) === canonicalJson(draft) ? [] : ['draft']),
        ...(stored.leadId === leadId ? [] : ['leadId']),
        ...(stored.validUntil === validUntil ? [] : ['validUntil']),
        ...(stored.status === 'draft' ? [] : ['status']),
      ];
      await tx
        .update(proposals)
        .set({ ...values, status: 'draft', decidedAt: null, revision: stored.revision + 1, updatedAt: new Date() })
        .where(eq(proposals.id, stored.id));
      await replaceReviewLinks(tx, { kind: 'proposal', targetId: stored.id }, actor);
      await writeAudit(tx, { actor, action: 'proposal.update', entityType: 'proposal', entityId: stored.id, fields });
      return { entityId: stored.id };
    },
    load: findProposal,
  });
}

const INCOMPLETE = 'This proposal cannot be sent yet. Complete the marked parts.';

/** For a draft that was saved before the schema became stricter. The editor can still repair it. */
function outdatedDraft(error: z.ZodError): MutationFailure {
  const fields = error.issues.flatMap((issue) =>
    issue.code === 'unrecognized_keys' ? issue.keys.map((key) => [...issue.path, key]) : [issue.path],
  );
  const message = 'This field does not follow the current rules. Check it, then save again.';
  return invalid('proposal_incomplete', INCOMPLETE, Object.fromEntries(fields.map((path) => [path.join('.') || '_', message])));
}

/**
 * Stores the draft as a version that can never change, and makes the link for the client. `rawToken` is
 * in this answer only: it is stored nowhere, so a retry gets null and has to make the link again with
 * `reissueReviewLink`.
 *
 * The lead moves to `proposal`. A lead that is already won or lost stays as it is, and a proposal
 * without a lead is sent all the same.
 */
export async function sendProposal(
  id: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ proposal: ProposalRecord; linkId: string; rawToken: string | null }>> {
  const sentBy = actor.userId;
  if (!sentBy) throw new Error('Only a signed-in user can send a proposal.');
  let rawToken: string | null = null;
  const result = await runMutation({
    actor,
    operationId,
    kind: 'proposal.send',
    input: { id, expectedRevision },
    run: async (tx) => {
      const locked = await lockEditableProposal(tx, id, expectedRevision);
      if ('ok' in locked) return locked;
      const { client, proposal } = locked;
      if (proposal.status !== 'draft') {
        return invalid('not_a_draft', 'Only a draft can be sent. Reload the page to see its latest status.');
      }
      const parsed = proposalDraftSchema.safeParse(proposal.draftJson);
      if (!parsed.success) return outdatedDraft(parsed.error);
      const draft = parsed.data;
      const now = new Date();
      const today = todayJakarta(now);
      const { validUntil } = proposal;
      const problems = validateProposalForSend(draft, validUntil, today);
      if (problems.length > 0 || validUntil === null) {
        return invalid(
          'proposal_incomplete',
          INCOMPLETE,
          Object.fromEntries(problems.map(({ code, path }) => [path, PROPOSAL_MESSAGES[code]])),
        );
      }

      if (proposal.leadId) await advanceLead(tx, client, proposal.leadId, 'proposal', actor);
      await recordClientActivity(tx, client.id, today);
      // Late, because everyone who sends a proposal waits for this number until the transaction ends.
      const number = proposal.number ?? (await nextDocumentNumber(tx, 'PRO', Number(today.slice(0, 4))));
      const versionNo = proposal.currentVersion + 1;
      const totals = proposalTotals(draft);
      await tx.insert(proposalVersions).values({
        proposalId: proposal.id,
        versionNo,
        contentJson: draft,
        contentHash: contentHash(draft),
        onceTotal: totals.once,
        monthlyTotal: totals.monthly,
        sentAt: now,
        sentBy,
      });
      await tx
        .update(proposals)
        .set({
          number,
          currentVersion: versionNo,
          status: 'terkirim',
          revision: proposal.revision + 1,
          updatedAt: now,
        })
        .where(eq(proposals.id, proposal.id));
      const snapshot: ProposalSnapshot = {
        number,
        versionNo,
        clientName: client.billingName ?? client.name,
        sentOn: today,
        validUntil,
        content: draft,
      };
      const link = await createReviewLink(tx, {
        kind: 'proposal',
        targetId: proposal.id,
        clientId: client.id,
        locale: draft.locale,
        snapshot,
        expiresAt: endOfDayJakarta(validUntil),
        actor,
      });
      rawToken = link.rawToken;
      await writeAudit(tx, { actor, action: 'proposal.send', entityType: 'proposal', entityId: proposal.id });
      // The link, because a proposal can be sent again later and a retry must find its own link.
      return { entityId: link.linkId };
    },
    load: async (tx, linkId) => {
      const [found] = await tx
        .select({ proposal: proposals })
        .from(reviewLinks)
        .innerJoin(proposals, eq(proposals.id, reviewLinks.targetId))
        .where(eq(reviewLinks.id, linkId));
      return found ? { ...found, linkId } : null;
    },
  });
  if (!result.ok) return result;
  return { ...result, value: { ...result.value, rawToken: result.replayed ? null : rawToken } };
}

/** Only a draft. What was sent has to be edited first, which closes the link of the client. */
export async function cancelProposal(
  id: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ProposalRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'proposal.cancel',
    input: { id, expectedRevision },
    run: async (tx) => {
      const locked = await lockEditableProposal(tx, id, expectedRevision);
      if ('ok' in locked) return locked;
      const { proposal } = locked;
      if (proposal.status !== 'draft') {
        return invalid('not_a_draft', 'Only a draft can be cancelled. Edit the proposal first so that it becomes a draft again.');
      }
      await tx
        .update(proposals)
        .set({ status: 'dibatalkan', revision: proposal.revision + 1, updatedAt: new Date() })
        .where(eq(proposals.id, proposal.id));
      await writeAudit(tx, { actor, action: 'proposal.cancel', entityType: 'proposal', entityId: proposal.id });
      return { entityId: proposal.id };
    },
    load: findProposal,
  });
}

/* ------------------------------------------------------------- daily job */

/** Far more than one day brings. */
const MAX_EXPIRED_PER_RUN = 100;
/** No proposal is started after this, because a job that is given up after 8 seconds is not stopped. */
const EXPIRE_FOR_MS = 5_000;
/** Long enough for someone who is just saving. Whoever holds a client longer keeps it until the next run. */
const EXPIRE_LOCK_MS = 500;
const EXPIRE_STATEMENT_MS = 2_500;
const LOCK_TIMEOUT = 'SQLSTATE 55P03';

/**
 * Marks proposals that were valid until a day before `today`, the oldest first, and gives how many. Only
 * for the lists: an answer after the last day is refused because the link has expired, whether this has
 * run or not. It also takes the proposals of anonymized clients, or they would come back every day.
 *
 * Running it twice at once marks and counts each proposal once. A client that someone else holds is
 * skipped with all its proposals, and what does not fit in one run is left for the next. One that fails
 * does not stop the others; the first error is thrown at the end.
 */
export async function expireProposals(
  today: IsoDate,
  { limit = MAX_EXPIRED_PER_RUN, forMs = EXPIRE_FOR_MS }: { limit?: number; forMs?: number } = {},
): Promise<number> {
  const stopAt = Date.now() + forMs;
  const db = getBusinessDb();
  const actor: Actor = { userId: null, label: 'sistem', correlationId: crypto.randomUUID() };
  const isDue = and(eq(proposals.status, 'terkirim'), lt(proposals.validUntil, today));
  const due = await db
    .select({ id: proposals.id, clientId: proposals.clientId })
    .from(proposals)
    .where(isDue)
    .orderBy(asc(proposals.validUntil), asc(proposals.id))
    .limit(limit);

  let expired = 0;
  const errors: unknown[] = [];
  const heldClients = new Set<string>();
  for (const { id, clientId } of due) {
    if (Date.now() >= stopAt) break;
    if (heldClients.has(clientId)) continue;
    try {
      expired += await db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT set_config('lock_timeout', ${String(EXPIRE_LOCK_MS)}, true),
            set_config('statement_timeout', ${String(EXPIRE_STATEMENT_MS)}, true)`,
        );
        await lockClient(tx, clientId);
        // The WHERE is checked again on the newest row, after waiting for whoever held the client.
        const marked = await tx
          .update(proposals)
          .set({ status: 'kedaluwarsa', revision: sql`${proposals.revision} + 1`, updatedAt: new Date() })
          .where(and(eq(proposals.id, id), isDue))
          .returning({ id: proposals.id });
        if (marked.length === 0) return 0;
        await writeAudit(tx, { actor, action: 'proposal.expire', entityType: 'proposal', entityId: id, fields: ['status'] });
        return 1;
      });
    } catch (error) {
      if (errorName(error) === LOCK_TIMEOUT) heldClients.add(clientId);
      else errors.push(error);
    }
  }
  if (errors.length > 0) throw errors[0];
  return expired;
}

/* ---------------------------------------------------------- client answers */

const ANSWERS = {
  setuju: { status: 'disetujui', action: 'proposal.approve' },
  revisi: { status: 'revisi', action: 'proposal.request_revision' },
  tolak: { status: 'ditolak', action: 'proposal.reject' },
} as const satisfies Record<ReviewDecision, { status: ProposalStatus; action: string }>;

/**
 * An approval wins the lead, also one that someone had marked as lost, makes the client a client, and
 * makes the project, with a retainer when there are monthly prices. All of it is stored together with the answer or not at all.
 * Without a lead the client becomes one all the same: `provenClient` counts approved proposals. After a
 * revision or a rejection the lead stays as it is.
 */
export const proposalReview: ReviewKindRules = {
  itemRefs: () => [MAIN_ITEM],
  accepts: ({ payload }) => payload === null,
  lock: async (tx, { link, client, actor }) => {
    const proposal = await lockProposal(tx, link.targetId);
    if (!proposal || proposal.clientId !== client.id) return null;
    const { leadId } = proposal;
    if (leadId) await tx.select({ id: leads.id }).from(leads).where(eq(leads.id, leadId)).for('no key update');
    const { versionNo } = link.snapshotJson as ProposalSnapshot;
    // An answer only ever counts for the version that the client has read.
    const isWaiting = proposal.status === 'terkirim' && proposal.currentVersion === versionNo;
    return {
      isOpen: () => isWaiting,
      apply: async ({ decision }, decidedAt) => {
        const { status, action } = ANSWERS[decision];
        await tx
          .update(proposals)
          .set({ status, decidedAt, revision: proposal.revision + 1, updatedAt: decidedAt })
          .where(eq(proposals.id, proposal.id));
        await writeAudit(tx, { actor, action, entityType: 'proposal', entityId: proposal.id, fields: ['status'] });
        const today = todayJakarta(decidedAt);
        await recordClientActivity(tx, client.id, today);
        if (decision !== 'setuju') return;
        const hasWon = leadId !== null && (await advanceLead(tx, client, leadId, 'menang', actor));
        if (!hasWon) await setClientStage(tx, client, 'klien', actor);
        const [version] = await tx
          .select({ id: proposalVersions.id })
          .from(proposalVersions)
          .where(and(eq(proposalVersions.proposalId, proposal.id), eq(proposalVersions.versionNo, versionNo)));
        // The link is locked by now. A project that is only being made is no lock anyone can wait for.
        const projectId = await createProjectFromProposal(tx, { proposalVersionId: version!.id, actor, today });
        await createRetainerFromProposal(tx, { proposalVersionId: version!.id, projectId, actor, today });
      },
      // The date belongs to what the client has read, so a new token does not extend it.
      renewUntil: (now) => {
        if (proposal.status === 'kedaluwarsa' || (isWaiting && hasExpired(link, now))) {
          return invalid('link_expired', 'This proposal has expired. Change its date, then send it again.');
        }
        return isWaiting
          ? link.expiresAt
          : invalid('proposal_not_waiting', 'This proposal is not waiting for an answer from the client. Send it again to create a link.');
      },
    };
  },
};
