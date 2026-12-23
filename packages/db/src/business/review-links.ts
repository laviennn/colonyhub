import crypto from 'node:crypto';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import {
  MAIN_ITEM,
  type ClientLocale,
  type ReviewDecision,
  type ReviewKind,
  type ReviewState,
} from '@colonyhub/content/business';
import { hashToken } from '../auth';
import { contentHash } from './canonical-json';
import type { ClientRecord } from './client-lock';
import { writeAudit, type Actor, type BusinessTx, type MutationFailure } from './runtime';
import { reviewDecisions, reviewLinks } from './schema';

/*
 * What every kind of client link shares. A module such as proposals.ts makes and withdraws its links
 * with this, and describes in `ReviewKindRules` what an answer does. reviews.ts brings both together.
 */

export type ReviewLinkRow = typeof reviewLinks.$inferSelect;
export type ReviewDecisionRow = typeof reviewDecisions.$inferSelect;

export type ReviewAnswer = { itemRef: string; decision: ReviewDecision; note: string | null; payload: unknown };

/** The locked record behind a link. */
export type ReviewTarget = {
  /** False when this item no longer waits for an answer. The link itself is checked by the caller. */
  isOpen: (itemRef: string) => boolean;
  /**
   * Carries out one answer, in the transaction that stores it. When this throws, the answer is not
   * stored either.
   */
  apply: (answer: ReviewAnswer, decidedAt: Date) => Promise<void>;
  /** Until when a link with a new token works, or why there cannot be one. */
  renewUntil: (now: Date) => Date | MutationFailure;
};

export type ReviewKindRules = {
  itemRefs: (link: ReviewLinkRow) => readonly string[];
  /** Whether this kind has such an answer, with such a payload. */
  accepts: (answer: ReviewAnswer) => boolean;
  /**
   * Locks the record, then the other rows that an answer changes, several in the order of their ids.
   * The client is locked already and the link comes afterwards. Null when the record is gone.
   */
  lock: (
    tx: BusinessTx,
    context: { link: ReviewLinkRow; client: ClientRecord; actor: Actor },
  ) => Promise<ReviewTarget | null>;
};

/** `raw` goes into the address for the client. Only the hash is ever stored. */
export function newReviewToken(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(32).toString('base64url');
  return { raw, hash: hashToken(raw) };
}

/** The caller holds the client and the target, and withdraws the earlier links of the target itself. */
export async function createReviewLink(
  tx: BusinessTx,
  input: {
    kind: ReviewKind;
    targetId: string;
    clientId: string;
    locale: ClientLocale;
    /** Everything the page shows. It never changes, so it also says what the client agreed to. */
    snapshot: unknown;
    expiresAt: Date;
    actor: Actor;
  },
): Promise<{ linkId: string; rawToken: string }> {
  const { kind, targetId, clientId, locale, snapshot, expiresAt, actor } = input;
  if (!actor.userId) throw new Error('Only a signed-in user can make a client link.');
  const token = newReviewToken();
  const [link] = await tx
    .insert(reviewLinks)
    .values({
      kind,
      targetId,
      clientId,
      locale,
      tokenHash: token.hash,
      snapshotJson: snapshot,
      snapshotHash: contentHash(snapshot),
      expiresAt,
      createdBy: actor.userId,
    })
    .returning({ id: reviewLinks.id });
  await writeAudit(tx, { actor, action: 'review_link.create', entityType: 'review_link', entityId: link!.id });
  return { linkId: link!.id, rawToken: token.raw };
}

/**
 * Closes the links of a record that has changed, for good. That includes one that was revoked by hand:
 * otherwise a new token could open the old version again. The caller holds the client and the target.
 */
export async function replaceReviewLinks(
  tx: BusinessTx,
  target: { kind: ReviewKind; targetId: string },
  actor: Actor,
): Promise<void> {
  const now = new Date();
  const replaced = await tx
    .update(reviewLinks)
    .set({
      revokedAt: sql`coalesce(${reviewLinks.revokedAt}, ${now.toISOString()}::timestamptz)`,
      revokeReason: 'diganti',
      updatedAt: now,
    })
    .where(
      and(
        eq(reviewLinks.kind, target.kind),
        eq(reviewLinks.targetId, target.targetId),
        or(isNull(reviewLinks.revokedAt), eq(reviewLinks.revokeReason, 'manual')),
      ),
    )
    .returning({ id: reviewLinks.id });
  for (const { id } of replaced) {
    await writeAudit(tx, { actor, action: 'review_link.revoke', entityType: 'review_link', entityId: id });
  }
}

/** The last millisecond of `expiresAt` still counts. */
export function hasExpired(link: Pick<ReviewLinkRow, 'expiresAt'>, now: Date): boolean {
  return now.getTime() > link.expiresAt.getTime();
}

/** An answered link stays readable for the client after its last day, until someone revokes it. */
export function reviewState(
  link: Pick<ReviewLinkRow, 'revokedAt' | 'expiresAt'>,
  decisions: readonly { itemRef: string }[],
  now: Date,
  itemRefs: readonly string[] = [MAIN_ITEM],
): ReviewState {
  if (link.revokedAt) return 'dicabut';
  if (itemRefs.every((ref) => decisions.some(({ itemRef }) => itemRef === ref))) return 'diputuskan';
  return hasExpired(link, now) ? 'kedaluwarsa' : 'aktif';
}
