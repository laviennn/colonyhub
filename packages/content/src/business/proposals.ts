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
  units: UnitSlug[];
  summary: string;
  scope: { id: string; unit: UnitSlug; text: string }[];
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
  .uuid('Kode baris tidak valid.')
  .transform((id) => id.toLowerCase());

function rows<T extends z.ZodRawShape>(max: number, shape: T) {
  return z.array(z.object({ id: rowIdSchema, ...shape }).strict()).max(max, `Paling banyak ${max} baris.`);
}

function wholeNumber(min: number, max: number) {
  const message = `Isi angka bulat dari ${min} sampai ${max}.`;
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
    scope: rows(100, { unit: unitSchema, text: line(500) }),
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
    for (const list of ['scope', 'exclusions', 'lines', 'milestones', 'installments'] as const) {
      draft[list].forEach(({ id }, index) => {
        if (seen.has(id)) {
          context.addIssue({ code: z.ZodIssueCode.custom, path: [list, index, 'id'], message: 'Kode baris dipakai dua kali.' });
        }
        seen.add(id);
      });
    }
    const milestones = new Set(draft.milestones.map(({ id }) => id));
    draft.installments.forEach(({ milestoneId }, index) => {
      if (milestoneId === null || milestones.has(milestoneId)) return;
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['installments', index, 'milestoneId'],
        message: PROPOSAL_MESSAGES.milestone_unknown,
      });
    });
  });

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

/* ---------------------------------------------------------------- exclusions */

/** What the service pages call a unit when they say that it does the work. */
const HANDLING_NAMES: Record<UnitSlug, string> = {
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
  return UNIT_SLUGS.find((unit) => HANDLING_NAMES[unit] === name) ?? null;
}

/**
 * Drops what the proposal would exclude and include at once: work that is left to a unit which is part
 * of it. Apply it again when the units of a draft change.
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
  text_required: 'Teks ini belum diisi. Isi, atau hapus barisnya.',
  amount_required: 'Semua harga masih Rp0. Isi nominal paling sedikit satu baris.',
  scope_empty: 'Isi paling sedikit satu cakupan.',
  lines_empty: 'Isi paling sedikit satu baris harga.',
  unit_required: 'Pilih unit untuk baris jasa ini.',
  unit_not_selected: 'Unit ini tidak dipilih untuk proposal ini. Tambahkan unitnya, atau ganti di baris ini.',
  installments_mismatch: 'Jumlah semua termin harus sama dengan total biaya sekali bayar.',
  installment_amount_required: 'Termin ini masih Rp0. Isi nominalnya, atau hapus terminnya.',
  installment_ambiguous: 'Termin ini punya milestone dan tanggal. Pilih salah satu.',
  milestone_reused: 'Milestone ini sudah dipakai termin lain. Satu milestone hanya untuk satu termin.',
  milestone_unknown: 'Milestone termin ini sudah tidak ada. Pilih yang lain.',
  monthly_missing: 'Ada biaya bulanan. Isi ketentuan tagihan bulanannya.',
  valid_until_missing: 'Isi tanggal terakhir proposal ini berlaku.',
  valid_until_past: 'Tanggal berlaku sudah lewat. Pilih hari ini atau sesudahnya.',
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
  const needSelected = (unit: UnitSlug, path: string) => {
    if (!draft.units.includes(unit)) report('unit_not_selected', path);
  };

  needText(draft.title, 'title');

  if (draft.scope.length === 0) report('scope_empty', 'scope');
  draft.scope.forEach(({ unit, text }, index) => {
    needSelected(unit, `scope.${index}.unit`);
    needText(text, `scope.${index}.text`);
  });
  draft.exclusions.forEach(({ text }, index) => needText(text, `exclusions.${index}.text`));

  // One line may be free, such as a consultation, but a proposal without any price is unfinished.
  if (draft.lines.length === 0) report('lines_empty', 'lines');
  else if (draft.lines.every(({ amount }) => amount === 0)) report('amount_required', 'lines');
  draft.lines.forEach(({ unit, kind, description }, index) => {
    if (unit) needSelected(unit, `lines.${index}.unit`);
    else if (kind === 'jasa') report('unit_required', `lines.${index}.unit`);
    needText(description, `lines.${index}.description`);
  });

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
