import { z } from 'zod';
import type { IsoDate } from './common';
import { clearable, paragraph, requiredLine } from './fields';
import { readStoredDraft, type ProposalDraft } from './proposals';

/** What a client can open with a link, without an account. */
export const REVIEW_KINDS = ['proposal', 'deliverable', 'content', 'report', 'portfolio', 'testimonial'] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

export const REVIEW_DECISIONS = ['setuju', 'revisi', 'tolak'] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

/** `manual` can be undone with a new link. `diganti` means that the document has changed since. */
export type ReviewRevokeReason = 'manual' | 'diganti';

export type ReviewState = 'aktif' | 'diputuskan' | 'kedaluwarsa' | 'dicabut';

/** The item of a link that has only one. */
export const MAIN_ITEM = 'utama';

/** What the client reads: the version that was sent, whatever happens to the proposal afterwards. */
export type ProposalSnapshot = {
  number: string;
  versionNo: number;
  /** The billing name of the client when it was sent. */
  clientName: string;
  sentOn: IsoDate;
  /** The client can answer until the end of this day in Jakarta. */
  validUntil: IsoDate;
  content: ProposalDraft;
};

/** Also for a proposal that was sent before its scope had headings. */
export const readProposalSnapshot = (stored: ProposalSnapshot): ProposalSnapshot => ({
  ...stored,
  content: readStoredDraft(stored.content),
});

/** What the client looks at to approve a deliverable. The last day is that of the link, which can be renewed. */
export type DeliverableSnapshot = {
  clientName: string;
  projectName: string;
  title: string;
  linkUrl: string;
  sentOn: IsoDate;
};

const composed = (text: string) => text.normalize('NFC');
/**
 * Phones and computers write the same accent as one character or as two. Once more at the end, because
 * taking out a character without a width can bring a letter and its accent together.
 */
const deciderNameSchema = z.string().transform(composed).pipe(requiredLine(120)).transform(composed);

/** What a client sends: who answers, and one answer per item. */
export const reviewSubmissionSchema = z
  .object({
    name: deciderNameSchema,
    decisions: z
      .array(
        z
          .object({
            itemRef: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
            decision: z.enum(REVIEW_DECISIONS),
            note: clearable(paragraph(2000)).transform((note) => note ?? null),
            /** Each kind of link checks this itself. */
            payload: z.unknown().transform((payload) => payload ?? null),
          })
          .strict(),
      )
      .min(1)
      .max(40),
  })
  .strict()
  .superRefine(({ decisions }, context) => {
    const seen = new Set<string>();
    decisions.forEach(({ itemRef, decision, note }, index) => {
      const report = (field: string, message: string) =>
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['decisions', index, field], message });
      if (seen.has(itemRef)) report('itemRef', 'This item is answered twice.');
      seen.add(itemRef);
      if (decision !== 'setuju' && note === null) report('note', 'Required.');
    });
  });
