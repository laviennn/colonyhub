import { cache } from 'react';
import {
  clientMoment,
  type ClientLocale,
  type ContentSnapshot,
  type DeliverableSnapshot,
  type PortfolioReviewSnapshot,
  type ProposalSnapshot,
  type ReportSnapshot,
  type ReviewDecision,
  type TestimonialSnapshot,
} from '@colonyhub/content/business';
import {
  answerableContentIds,
  errorName,
  getReviewByToken,
  isBusinessSuiteEnabled,
  type ReviewDecisionRecord,
  type ReviewLinkRecord,
} from '@colonyhub/db';

/** An answer as the page shows it, with nothing that is only for colonyhub. */
export type RecordedAnswer = {
  itemRef: string;
  decision: ReviewDecision;
  note: string | null;
  name: string;
  /** In words, in Jakarta time. */
  when: string;
};

export const recordedAnswer = (
  { itemRef, decision, note, decidedByName, decidedAt }: ReviewDecisionRecord,
  locale: ClientLocale,
): RecordedAnswer => ({ itemRef, decision, note, name: decidedByName, when: clientMoment(decidedAt, locale) });

export type OpenReview = {
  status: 'open';
  locale: ClientLocale;
  /** No person has seen the page yet, as far as we know. */
  isFirstVisit: boolean;
  answers: RecordedAnswer[];
  /** A new kind of link adds its own here. */
  document:
    | { kind: 'proposal'; snapshot: ProposalSnapshot }
    | {
        kind: 'deliverable';
        snapshot: DeliverableSnapshot;
        /** The last moment to answer, in words. A new link can move it, so it is not in the snapshot. */
        until: string;
      }
    | {
        kind: 'content';
        snapshot: ContentSnapshot;
        until: string;
        /** What can still be answered as it is shown here. The rest has changed since, or was taken back. */
        openRefs: string[];
      }
    | { kind: 'report'; snapshot: ReportSnapshot; until: string }
    | { kind: 'portfolio'; snapshot: PortfolioReviewSnapshot; until: string }
    | { kind: 'testimonial'; snapshot: TestimonialSnapshot; until: string };
};

/** Null when there is nothing to show, also for a kind that has no page yet. */
async function documentOf(link: ReviewLinkRecord): Promise<OpenReview['document'] | null> {
  if (link.kind === 'proposal' && link.snapshot) return { kind: link.kind, snapshot: link.snapshot };
  if (link.kind === 'deliverable' && link.snapshot) {
    return { kind: link.kind, snapshot: link.snapshot, until: clientMoment(link.expiresAt, link.locale) };
  }
  if (link.kind === 'content' && link.snapshot?.items) {
    const openRefs = await answerableContentIds(link.id);
    return { kind: link.kind, snapshot: link.snapshot, until: clientMoment(link.expiresAt, link.locale), openRefs };
  }
  if (link.kind === 'report' && link.snapshot) {
    return { kind: link.kind, snapshot: link.snapshot, until: clientMoment(link.expiresAt, link.locale) };
  }
  if (link.kind === 'portfolio' && link.snapshot) {
    return { kind: link.kind, snapshot: link.snapshot, until: clientMoment(link.expiresAt, link.locale) };
  }
  if (link.kind === 'testimonial' && link.snapshot) {
    return { kind: link.kind, snapshot: link.snapshot, until: clientMoment(link.expiresAt, link.locale) };
  }
  return null;
}

/**
 * What the page shows for a link, read once per request. `closed` is also a link that does not exist, such
 * as an old one after a new token was made, and `off` is the switch. Reading changes nothing: messengers
 * open links for a preview.
 */
export const readReview = cache(
  async (token: string): Promise<OpenReview | { status: 'off' | 'closed' | 'failed' }> => {
    if (!isBusinessSuiteEnabled()) return { status: 'off' };
    try {
      const found = await getReviewByToken(token);
      const document = found && (await documentOf(found.link));
      if (!document) return { status: 'closed' };
      const { locale, firstOpenedAt } = found.link;
      return {
        status: 'open',
        locale,
        isFirstVisit: firstOpenedAt === null,
        answers: found.decisions.map((decision) => recordedAnswer(decision, locale)),
        document,
      };
    } catch (error) {
      // Neither the address nor the message, which can quote what it failed on.
      console.error(`[review] ${JSON.stringify({ event: 'read_failed', name: errorName(error) })}`);
      return { status: 'failed' };
    }
  },
);
