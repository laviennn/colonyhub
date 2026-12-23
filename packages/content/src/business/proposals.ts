import { z } from 'zod';
import { isoDateSchema, UNIT_SLUGS, type IsoDate, type Model, type UnitSlug } from './common';
import { line, paragraph, requiredLine, unitsSchema } from './fields';
import { rupiahSchema } from './money';

export const PROPOSAL_STATUSES = [
  'draft',
  'terkirim',
  'disetujui',
  'ditolak',
  'revisi',
  'kedaluwarsa',
  'dibatalkan',
] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/** Every row keeps its id, so that projects and invoices can point back to it. */
export type ProposalDraft = {
  title: string;
  model: Model;
  locale: 'en' | 'id';
  /** Every unit that a heading or a price names. Worked out when the draft is saved, never chosen. */
  units: UnitSlug[];
  summary: string;
  /** The parts of the scope, in the order of the document. A unit is for colonyhub; clients read the title. */
  headings: { id: string; title: string; unit: UnitSlug | null }[];
  scope: { id: string; headingId: string; text: string }[];
  exclusions: { id: string; text: string }[];
  /** `titipan` is money of the client that is passed on, such as an ad budget. */
  lines: {
    id: string;
    unit: UnitSlug | null;
    kind: 'jasa' | 'titipan';
    billing: 'sekali' | 'bulanan';
    description: string;
    amount: number;
  }[];
  milestones: { id: string; title: string; dueOn: IsoDate | null }[];
  /** Billed with its milestone or on its own date; with neither, on approval. */
  installments: { id: string; label: string; amount: number; milestoneId: string | null; dueOn: IsoDate | null }[];
  /** Without `startsOn` it starts on the day of approval, without `months` it goes on until it is stopped. */
  monthly: { startsOn: IsoDate | null; months: number | null; issueDay: number } | null;
  assumptions: string;
};

/* --------------------------------------------- what an empty term means */

/** For an installment with neither a milestone nor a date, and for monthly billing without a start. */
export const ON_APPROVAL: Record<ProposalDraft['locale'], string> = { id: 'Saat disetujui', en: 'On approval' };

/** How long the monthly billing goes on, as the client and the team read it. */
export function monthlyDuration(months: number | null, locale: ProposalDraft['locale']): string {
  if (months === null) return locale === 'id' ? 'Berjalan sampai dihentikan' : 'Runs until stopped';
  if (locale === 'id') return `${months} bulan`;
  return months === 1 ? '1 month' : `${months} months`;
}

/* ---------------------------------------------------------------- saving */

const unitSchema = z.enum(UNIT_SLUGS);
// In lower case, because Postgres and a comparison here must agree on what the same id is.
const rowIdSchema = z
  .string()
  .uuid('The row code is not valid.')
  .transform((id) => id.toLowerCase());

function rows<T extends z.ZodRawShape>(max: number, shape: T) {
  return z.array(z.object({ id: rowIdSchema, ...shape }).strict()).max(max, `At most ${max} rows.`);
}

function wholeNumber(min: number, max: number) {
  const message = `Enter a whole number from ${min} to ${max}.`;
  return z.number().int(message).min(min, message).max(max, message);
}

/**
 * What can be saved. A draft may be unfinished: texts can be empty, amounts 0 and lists empty.
 * Refused is what no later step could repair or trust: unknown or missing fields, an empty title,
 * amounts and dates that are not valid, an id used twice, and an installment whose milestone is gone.
 * Everything else that a client must not receive is left to `validateProposalForSend`.
 */
export const proposalDraftSchema: z.ZodType<ProposalDraft> = z
  .object({
    title: requiredLine(200),
    model: z.enum(['seed', 'grow', 'scale']),
    locale: z.enum(['en', 'id']),
    units: unitsSchema,
    summary: paragraph(4000),
    headings: rows(50, { title: line(200), unit: unitSchema.nullable() }),
    scope: rows(100, { headingId: rowIdSchema, text: line(500) }),
    exclusions: rows(100, { text: line(500) }),
    lines: rows(100, {
      unit: unitSchema.nullable(),
      kind: z.enum(['jasa', 'titipan']),
      billing: z.enum(['sekali', 'bulanan']),
      description: line(300),
      amount: rupiahSchema,
    }),
    milestones: rows(50, { title: line(200), dueOn: isoDateSchema.nullable() }),
    installments: rows(50, {
      label: line(200),
      amount: rupiahSchema,
      milestoneId: rowIdSchema.nullable(),
      dueOn: isoDateSchema.nullable(),
    }),
    monthly: z
      .object({
        startsOn: isoDateSchema.nullable(),
        months: wholeNumber(1, 120).nullable(),
        issueDay: wholeNumber(1, 31),
      })
      .strict()
      .nullable(),
    assumptions: paragraph(4000),
  })
  .strict()
  .superRefine((draft, context) => {
    const seen = new Set<string>();
    for (const list of ['headings', 'scope', 'exclusions', 'lines', 'milestones', 'installments'] as const) {
      draft[list].forEach(({ id }, index) => {
        if (seen.has(id)) {
          context.addIssue({ code: z.ZodIssueCode.custom, path: [list, index, 'id'], message: 'A row code is used twice.' });
        }
        seen.add(id);
      });
    }
    const headings = new Set(draft.headings.map(({ id }) => id));
    draft.scope.forEach(({ headingId }, index) => {
      if (headings.has(headingId)) return;
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scope', index, 'headingId'],
        message: 'The heading of this row no longer exists.',
      });
    });
    const milestones = new Set(draft.milestones.map(({ id }) => id));
    draft.installments.forEach(({ milestoneId }, index) => {
      if (milestoneId === null || milestones.has(milestoneId)) return;
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['installments', index, 'milestoneId'],
        message: PROPOSAL_MESSAGES.milestone_unknown,
      });
    });
  })
  .transform((draft) => ({ ...draft, units: unitsOfDraft(draft) }));

/** What a proposal is saved as. The client cannot be changed later. */
export const proposalInputSchema = z
  .object({
    clientId: z.string().uuid(),
    leadId: z.string().uuid().nullable(),
    draft: proposalDraftSchema,
    validUntil: isoDateSchema.nullable(),
  })
  .strict();
export type ProposalInput = z.output<typeof proposalInputSchema>;

type HasUnit = { unit: UnitSlug | null };

/** The units that the work or the prices belong to, in the usual order. */
export function unitsOfDraft({ headings, lines }: { headings: readonly HasUnit[]; lines: readonly HasUnit[] }): UnitSlug[] {
  const named = new Set([...headings, ...lines].map(({ unit }) => unit));
  return UNIT_SLUGS.filter((unit) => named.has(unit));
}

/* ---------------------------------------------------------------- scope */

type ScopeGroup = ProposalDraft['headings'][number] & { rows: ProposalDraft['scope'] };

/** The scope as it is read: every heading with its rows. */
export const scopeGroups = ({ headings, scope }: Pick<ProposalDraft, 'headings' | 'scope'>): ScopeGroup[] =>
  headings.map((heading) => ({ ...heading, rows: scope.filter(({ headingId }) => headingId === heading.id) }));

/** Before 24 December 2026 a scope had no headings, and every row named its unit. */
type FirstDraft = Omit<ProposalDraft, 'headings' | 'scope'> & { scope: { id: string; unit: UnitSlug; text: string }[] };

const FIRST_HEADING_IDS = Object.fromEntries(
  UNIT_SLUGS.map((unit, index) => [unit, `00000000-0000-4000-8000-00000000000${index + 1}`]),
) as Record<UnitSlug, string>;

/** What is stored, in the shape of today. Its texts and their order stay what the client got. */
export function readStoredDraft(stored: ProposalDraft | FirstDraft): ProposalDraft {
  // Without a scope it was emptied, or it is broken. The rules for a draft say so where that matters.
  if ('headings' in stored || !stored.scope) return stored as ProposalDraft;
  const units = UNIT_SLUGS.filter((unit) => stored.scope.some((row) => row.unit === unit));
  return {
    ...stored,
    headings: units.map((unit) => ({ id: FIRST_HEADING_IDS[unit], title: UNIT_NAMES[unit], unit })),
    scope: stored.scope.map(({ id, unit, text }) => ({ id, headingId: FIRST_HEADING_IDS[unit], text })),
  };
}

/* ---------------------------------------------------------------- exclusions */

/** The official names, as the service pages use them too. */
export const UNIT_NAMES: Record<UnitSlug, string> = {
  strategy: 'Strategy Unit',
  creative: 'Creative Unit',
  'web-development': 'Build Unit',
  growth: 'Growth Unit',
  social: 'Social Unit',
  'data-analytics': 'Data Unit',
};

/** The unit an exclusion leaves the work to, as in `… (ditangani Build Unit)`. Null when it names none. */
export function unitHandling(exclusion: string): UnitSlug | null {
  const name = /\((?:ditangani|handled by) ([^()]+)\)$/i.exec(exclusion.trim())?.[1];
  return UNIT_SLUGS.find((unit) => UNIT_NAMES[unit] === name) ?? null;
}

/**
 * Drops what the proposal would exclude and include at once: work that is left to a unit which is part
 * of it.
 */
export function withoutHandledExclusions<T extends { text: string }>(
  exclusions: readonly T[],
  units: readonly UnitSlug[],
): T[] {
  return exclusions.filter(({ text }) => {
    const unit = unitHandling(text);
    return unit === null || !units.includes(unit);
  });
}

/* ---------------------------------------------------------------- totals */

function exactSum(amounts: number[]): number {
  const sum = amounts.reduce((total, amount) => total + amount, 0);
  // The parts are not negative, so when the sum is exact, every step on the way was too.
  if (!Number.isSafeInteger(sum) || !amounts.every((amount) => Number.isSafeInteger(amount) && amount >= 0)) {
    throw new RangeError('Amounts must be whole, not negative and small enough to add up exactly.');
  }
  return sum;
}

/** `passthrough` is a part of the other two, not an addition to them. */
export function proposalTotals({ lines }: Pick<ProposalDraft, 'lines'>): { once: number; monthly: number; passthrough: number } {
  const sumOf = (matches: (row: ProposalDraft['lines'][number]) => boolean) =>
    exactSum(lines.filter(matches).map(({ amount }) => amount));
  return {
    once: sumOf(({ billing }) => billing === 'sekali'),
    monthly: sumOf(({ billing }) => billing === 'bulanan'),
    passthrough: sumOf(({ kind }) => kind === 'titipan'),
  };
}

/* ---------------------------------------------------------------- sending */

/** What to tell the person who wants to send, for every code. */
export const PROPOSAL_MESSAGES = {
  text_required: 'This text is empty. Fill it in, or delete the row.',
  amount_required: 'All prices are still Rp0. Enter an amount on at least one row.',
  scope_empty: 'Add at least one heading with a row.',
  lines_empty: 'Enter at least one price row.',
  heading_empty: 'This heading has no rows yet. Add one, or delete the heading.',
  installments_mismatch: 'All installments must add up to the one-time total.',
  installment_amount_required: 'This installment is still Rp0. Enter its amount, or delete it.',
  installment_ambiguous: 'This installment has both a milestone and a date. Choose one.',
  milestone_reused: 'This milestone is already used by another installment. One milestone is for one installment only.',
  milestone_unknown: 'The milestone of this installment no longer exists. Choose another one.',
  monthly_missing: 'There are monthly costs. Fill in the terms of the monthly billing.',
  valid_until_missing: 'Enter the last day this proposal is valid.',
  valid_until_past: 'The valid until date has passed. Choose today or later.',
} as const;
export type ProposalProblemCode = keyof typeof PROPOSAL_MESSAGES;
/** `path` leads to the field in the draft, such as `lines.0.unit`, or is `validUntil`. */
export type ProposalProblem = { code: ProposalProblemCode; path: string };

/** Everything that keeps a saved draft from being sent, in the order of the draft. */
export function validateProposalForSend(
  draft: ProposalDraft,
  validUntil: IsoDate | null,
  today: IsoDate,
): ProposalProblem[] {
  const problems: ProposalProblem[] = [];
  const report = (code: ProposalProblemCode, path: string) => void problems.push({ code, path });
  const needText = (text: string, path: string) => {
    if (text.trim() === '') report('text_required', path);
  };

  needText(draft.title, 'title');

  if (draft.headings.length === 0) report('scope_empty', 'scope');
  scopeGroups(draft).forEach(({ title, rows }, index) => {
    const path = `headings.${index}.title`;
    if (rows.length === 0) report('heading_empty', path);
    else needText(title, path);
  });
  draft.scope.forEach(({ text }, index) => needText(text, `scope.${index}.text`));
  draft.exclusions.forEach(({ text }, index) => needText(text, `exclusions.${index}.text`));

  // One line may be free, such as a consultation, but a proposal without any price is unfinished.
  if (draft.lines.length === 0) report('lines_empty', 'lines');
  else if (draft.lines.every(({ amount }) => amount === 0)) report('amount_required', 'lines');
  draft.lines.forEach(({ description }, index) => needText(description, `lines.${index}.description`));

  draft.milestones.forEach(({ title }, index) => needText(title, `milestones.${index}.title`));

  if (exactSum(draft.installments.map(({ amount }) => amount)) !== proposalTotals(draft).once) {
    report('installments_mismatch', 'installments');
  }
  const milestones = new Set(draft.milestones.map(({ id }) => id));
  const billed = new Set<string>();
  draft.installments.forEach(({ label, amount, milestoneId, dueOn }, index) => {
    const path = `installments.${index}`;
    needText(label, `${path}.label`);
    if (amount === 0) report('installment_amount_required', `${path}.amount`);
    if (milestoneId === null) return;
    if (!milestones.has(milestoneId)) report('milestone_unknown', `${path}.milestoneId`);
    else if (billed.has(milestoneId)) report('milestone_reused', `${path}.milestoneId`);
    billed.add(milestoneId);
    if (dueOn !== null) report('installment_ambiguous', `${path}.dueOn`);
  });

  if (!draft.monthly && draft.lines.some(({ billing }) => billing === 'bulanan')) report('monthly_missing', 'monthly');

  if (validUntil === null) report('valid_until_missing', 'validUntil');
  else if (validUntil < today) report('valid_until_past', 'validUntil');
  return problems;
}
