import crypto from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import {
  reviewSubmissionSchema,
  type ClientLocale,
  type ContentSnapshot,
  type DeliverableSnapshot,
  type PortfolioReviewSnapshot,
  type TestimonialSnapshot,
  readProposalSnapshot,
  type ProposalSnapshot,
  type ReportSnapshot,
  type ReviewDecision,
  type ReviewKind,
  type ReviewRevokeReason,
  type ReviewState,
} from '@colonyhub/content/business';
import { hashToken } from '../auth';
import { isUuid } from '../repository';
import { canonicalJson } from './canonical-json';
import { invalid, lockClient, lockEditableClient, NOT_FOUND } from './client-lock';
import { contentReview } from './content-items';
import { deliverableReview } from './deliverable-reviews';
import { proposalReview } from './proposals';
import { reportReview } from './reports';
import { portfolioReview } from './showcase';
import { testimonialReview } from './testimonials';
import {
  hasExpired,
  newReviewToken,
  reviewState,
  type ReviewAnswer,
  type ReviewKindRules,
  type ReviewLinkRow,
} from './review-links';
import {
  getBusinessDb,
  runMutation,
  writeAudit,
  type Actor,
  type BusinessTx,
  type MutationFailure,
  type MutationResult,
} from './runtime';
import { reviewDecisions, reviewLinks } from './schema';

export { createReviewLink } from './review-links';

/**
 * What an answer does, per kind of link. A kind without rules answers a client with `closed`, and cannot get a
 * new token (`review_kind_unsupported`). It can always be revoked.
 */
const KIND_RULES: Partial<Record<ReviewKind, ReviewKindRules>> = {
  proposal: proposalReview,
  content: contentReview,
  deliverable: deliverableReview,
  report: reportReview,
  portfolio: portfolioReview,
  testimonial: testimonialReview,
};

export type ReviewLinkRecord = {
  id: string;
  locale: ClientLocale;
  expiresAt: Date;
  firstOpenedAt: Date | null;
  createdAt: Date;
} & (
  | { kind: 'proposal'; snapshot: ProposalSnapshot | null }
  | { kind: 'deliverable'; snapshot: DeliverableSnapshot | null }
  | { kind: 'content'; snapshot: ContentSnapshot | null }
  | { kind: 'report'; snapshot: ReportSnapshot | null }
  | { kind: 'portfolio'; snapshot: PortfolioReviewSnapshot | null }
  | { kind: 'testimonial'; snapshot: TestimonialSnapshot | null }
);

export type ReviewDecisionRecord = {
  itemRef: string;
  decision: ReviewDecision;
  note: string | null;
  payload: unknown;
  decidedByName: string;
  decidedAt: Date;
};

export type DecisionInput = ReviewAnswer;
export type DecisionResult = { itemRef: string; status: 'tersimpan' | 'diulang' | 'already_decided' | 'closed' };
export type SubmitResult =
  | { ok: true; results: DecisionResult[] }
  | { ok: false; reason: 'not_found' | 'closed' | 'invalid' };

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

async function findLinkByToken(rawToken: string): Promise<ReviewLinkRow | null> {
  if (!TOKEN_RE.test(rawToken)) return null;
  const [link] = await getBusinessDb().select().from(reviewLinks).where(eq(reviewLinks.tokenHash, hashToken(rawToken)));
  return link ?? null;
}

async function findLink(tx: Pick<BusinessTx, 'select'>, id: string): Promise<ReviewLinkRow | null> {
  if (!isUuid(id)) return null;
  const [link] = await tx.select().from(reviewLinks).where(eq(reviewLinks.id, id));
  return link ?? null;
}

/** The last lock of all: the client and the target come first. */
async function lockLink(tx: BusinessTx, id: string): Promise<ReviewLinkRow> {
  const [link] = await tx.select().from(reviewLinks).where(eq(reviewLinks.id, id)).for('no key update');
  // Links are never deleted.
  return link!;
}

const decisionsOf = (tx: Pick<BusinessTx, 'select'>, linkId: string) =>
  tx.select().from(reviewDecisions).where(eq(reviewDecisions.linkId, linkId));

/**
 * What the holder of a link may see. Null when the token is unknown, also when it was replaced. Once a
 * link is revoked, or has expired without an answer, its content and answers are left out. This never
 * changes anything: messengers open links to show a preview.
 */
export async function getReviewByToken(
  rawToken: string,
): Promise<{ state: ReviewState; link: ReviewLinkRecord; decisions: ReviewDecisionRecord[] } | null> {
  const link = await findLinkByToken(rawToken);
  if (!link) return null;
  const decisions = await decisionsOf(getBusinessDb(), link.id);
  const state = reviewState(link, decisions, new Date(), KIND_RULES[link.kind]?.itemRefs(link));
  const isReadable = state === 'aktif' || state === 'diputuskan';
  const { id, kind, locale, expiresAt, firstOpenedAt, createdAt } = link;
  const stored = isReadable ? link.snapshotJson : null;
  const snapshot = stored && kind === 'proposal' ? readProposalSnapshot(stored as ProposalSnapshot) : stored;
  return {
    state,
    link: { id, kind, locale, expiresAt, firstOpenedAt, createdAt, snapshot } as ReviewLinkRecord,
    decisions: isReadable
      ? decisions.map(({ itemRef, decision, note, payloadJson, decidedByName, decidedAt }) => ({
          itemRef,
          decision,
          note,
          payload: payloadJson,
          decidedByName,
          decidedAt,
        }))
      : [],
  };
}

/** Only for a request that the page itself sends once a person sees it. The first time stands. */
export async function markReviewOpened(rawToken: string): Promise<void> {
  if (!TOKEN_RE.test(rawToken)) return;
  await getBusinessDb()
    .update(reviewLinks)
    .set({ firstOpenedAt: new Date() })
    .where(
      and(
        eq(reviewLinks.tokenHash, hashToken(rawToken)),
        isNull(reviewLinks.firstOpenedAt),
        isNull(reviewLinks.revokedAt),
      ),
    );
}

/**
 * Stores the answers of a client and carries them out, all in one transaction.
 *
 * It does not go through `runMutation`: a client has no operation id, and does not need one. The locked
 * link has at most one answer per item, so what is stored already tells a repeated request (`diulang`)
 * from another answer (`already_decided`). The name counts as a part of the answer, because it says who
 * gave it. There is also no hash of what a client typed left behind to clean up.
 *
 * `closed` for the whole link means that none of its items can be answered. As the status of one item it
 * means that only this one no longer waits for an answer.
 */
export async function submitReviewDecisions(input: {
  rawToken: string;
  name: string;
  decisions: DecisionInput[];
}): Promise<SubmitResult> {
  const found = await findLinkByToken(input.rawToken);
  if (!found) return { ok: false, reason: 'not_found' };
  const parsed = reviewSubmissionSchema.safeParse({ name: input.name, decisions: input.decisions });
  if (!parsed.success) return { ok: false, reason: 'invalid' };
  const { name, decisions: answers } = parsed.data;
  const rules = KIND_RULES[found.kind];
  if (!rules) return { ok: false, reason: 'closed' };
  const itemRefs = rules.itemRefs(found);
  if (!answers.every((answer) => itemRefs.includes(answer.itemRef) && rules.accepts(answer))) {
    return { ok: false, reason: 'invalid' };
  }

  const actor: Actor = { userId: null, label: 'klien', correlationId: crypto.randomUUID() };
  return getBusinessDb().transaction(async (tx): Promise<SubmitResult> => {
    const client = await lockClient(tx, found.clientId);
    if (!client || client.anonymizedAt) return { ok: false, reason: 'closed' };
    const target = await rules.lock(tx, { link: found, client, actor });
    const link = await lockLink(tx, found.id);
    // A new token was made while this one waited.
    if (link.tokenHash !== found.tokenHash) return { ok: false, reason: 'not_found' };
    if (!target || link.revokedAt) return { ok: false, reason: 'closed' };

    // The clock is read after the last wait, so nothing is accepted on a day that is already over.
    const now = new Date();
    const stored = new Map((await decisionsOf(tx, link.id)).map((row) => [row.itemRef, row]));
    const isOpen = (itemRef: string) => !hasExpired(link, now) && target.isOpen(itemRef);
    if (itemRefs.every((itemRef) => !stored.has(itemRef) && !isOpen(itemRef))) return { ok: false, reason: 'closed' };

    const results: DecisionResult[] = [];
    const accepted: ReviewAnswer[] = [];
    for (const answer of answers) {
      const { itemRef, decision, note, payload } = answer;
      const earlier = stored.get(itemRef);
      if (earlier) {
        const isSame =
          canonicalJson([name, decision, note, payload]) ===
          canonicalJson([earlier.decidedByName, earlier.decision, earlier.note, earlier.payloadJson]);
        results.push({ itemRef, status: isSame ? 'diulang' : 'already_decided' });
      } else if (isOpen(itemRef)) {
        accepted.push(answer);
        results.push({ itemRef, status: 'tersimpan' });
      } else {
        results.push({ itemRef, status: 'closed' });
      }
    }
    if (accepted.length === 0) return { ok: true, results };
    await tx.insert(reviewDecisions).values(
      accepted.map(({ itemRef, decision, note, payload }) => ({
        linkId: link.id,
        itemRef,
        decision,
        note,
        payloadJson: payload,
        decidedByName: name,
        decidedAt: now,
      })),
    );
    await writeAudit(tx, { actor, action: 'review_link.answer', entityType: 'review_link', entityId: link.id });
    for (const answer of accepted) await target.apply(answer, now);
    return { ok: true, results };
  });
}

/** For choosing the permission. Null when there is no such link. */
export async function getReviewLinkKind(id: string): Promise<ReviewKind | null> {
  return (await findLink(getBusinessDb(), id))?.kind ?? null;
}

/**
 * Closes a link of any kind. It succeeds when the link is closed already, so it can be repeated without
 * an operation id. The first moment stands, and a link that was replaced stays replaced.
 *
 * A link whose every item was answered is refused with `link_decided`, because the client would lose the
 * document it agreed to and no new link can be made. `confirmDecided` closes it all the same, for a link
 * that got into the wrong hands. The answers and the record they belong to stay as they are.
 */
export async function revokeReviewLink(
  id: string,
  reason: ReviewRevokeReason,
  actor: Actor,
  { confirmDecided = false }: { confirmDecided?: boolean } = {},
): Promise<{ ok: true; value: { linkId: string } } | MutationFailure> {
  const found = await findLink(getBusinessDb(), id);
  if (!found) return NOT_FOUND;
  const closed = { ok: true, value: { linkId: found.id } } as const;
  return getBusinessDb().transaction(async (tx): Promise<typeof closed | MutationFailure> => {
    const client = await lockClient(tx, found.clientId);
    await KIND_RULES[found.kind]?.lock(tx, { link: found, client: client!, actor });
    const link = await lockLink(tx, found.id);
    if (link.revokeReason === 'diganti' || link.revokeReason === reason) return closed;
    const now = new Date();
    const itemRefs = KIND_RULES[link.kind]?.itemRefs(link);
    const state = reviewState({ ...link, revokedAt: null }, await decisionsOf(tx, link.id), now, itemRefs);
    if (state === 'diputuskan' && !confirmDecided) {
      return invalid(
        'link_decided',
        'The client has already answered with this link. If it is closed, the client can no longer open the document. Reload the page, then choose Close link.',
      );
    }
    await tx
      .update(reviewLinks)
      .set({ revokedAt: link.revokedAt ?? now, revokeReason: reason, updatedAt: now })
      .where(eq(reviewLinks.id, link.id));
    await writeAudit(tx, { actor, action: 'review_link.revoke', entityType: 'review_link', entityId: link.id });
    return closed;
  });
}

/**
 * Puts a new token in the same link; the old one is unknown from then on. Also for a link that was
 * revoked by hand. Like `sendProposal` it gives the token once, and null to a retry.
 */
export async function reissueReviewLink(
  id: string,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ linkId: string; rawToken: string | null }>> {
  let rawToken: string | null = null;
  const result = await runMutation({
    actor,
    operationId,
    kind: 'review_link.reissue',
    input: { id },
    run: async (tx) => {
      const found = await findLink(tx, id);
      if (!found) return NOT_FOUND;
      const client = await lockEditableClient(tx, found.clientId);
      if ('ok' in client) return client;
      const rules = KIND_RULES[found.kind];
      if (!rules) return invalid('review_kind_unsupported', 'This kind of link cannot be made again yet.');
      const target = await rules.lock(tx, { link: found, client, actor });
      const link = await lockLink(tx, found.id);
      if (!target) return NOT_FOUND;
      if (link.revokeReason === 'diganti') {
        return invalid('link_replaced', 'This document has changed, so the old link can no longer be opened. Send the new version.');
      }
      if ((await decisionsOf(tx, link.id)).length > 0) {
        return invalid('link_decided', 'The client has already answered with this link, so the link cannot be made again.');
      }
      const now = new Date();
      const expiresAt = target.renewUntil(now);
      if (!(expiresAt instanceof Date)) return expiresAt;
      const token = newReviewToken();
      await tx
        .update(reviewLinks)
        .set({ tokenHash: token.hash, expiresAt, revokedAt: null, revokeReason: null, updatedAt: now })
        .where(eq(reviewLinks.id, link.id));
      await writeAudit(tx, { actor, action: 'review_link.reissue', entityType: 'review_link', entityId: link.id });
      rawToken = token.raw;
      return { entityId: link.id };
    },
    load: async (_tx, linkId) => ({ linkId }),
  });
  if (!result.ok) return result;
  return { ...result, value: { ...result.value, rawToken: result.replayed ? null : rawToken } };
}
