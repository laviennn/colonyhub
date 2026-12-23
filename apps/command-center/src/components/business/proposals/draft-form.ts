import {
  proposalTotals,
  rupiahSchema,
  parseRupiah,
  type IsoDate,
  type Model,
  type ProposalDraft,
  unitsOfDraft,
  type UnitSlug,
} from '@colonyhub/content/business';
import { rupiahText, rupiahValue } from '../shared/rupiah-input';

/*
 * A draft as the editor holds it. A form keeps lists as texts, so every row is the JSON of one of the
 * types below, always with its keys in this order. Numbers and dates are what stands in their field.
 */

/** The unit is empty when the heading belongs to none. */
type HeadingRow = { id: string; title: string; unit: UnitSlug | '' };
type ScopeRow = { id: string; headingId: string; text: string };
type ExclusionRow = { id: string; text: string };
type LineRow = {
  id: string;
  /** Empty when the price belongs to no unit. */
  unit: UnitSlug | '';
  kind: 'jasa' | 'titipan';
  billing: 'sekali' | 'bulanan';
  description: string;
  amount: string;
};
type MilestoneRow = { id: string; title: string; dueOn: string };
/** `when` is empty for on approval, `ON_DATE`, or the id of a milestone. */
type InstallmentRow = { id: string; label: string; amount: string; when: string; dueOn: string };

type Rows = {
  headings: HeadingRow;
  scope: ScopeRow;
  exclusions: ExclusionRow;
  lines: LineRow;
  milestones: MilestoneRow;
  installments: InstallmentRow;
};
export type RowList = keyof Rows;
export type RowOf<L extends RowList> = Rows[L];

export const ON_DATE = 'tanggal';

/** The names are those of the server, so its messages find their field. */
export type EditorValues = {
  title: string;
  model: string;
  locale: string;
  summary: string;
  leadId: string;
  validUntil: string;
  headings: string[];
  scope: string[];
  exclusions: string[];
  lines: string[];
  milestones: string[];
  installments: string[];
  monthly: boolean;
  'monthly.startsOn': string;
  'monthly.months': string;
  'monthly.issueDay': string;
  assumptions: string;
};

export const packRows = (rows: readonly object[]): string[] => rows.map((row) => JSON.stringify(row));

/** `list` only says which rows these are. */
export const rowsOf = <L extends RowList>(list: L, texts: readonly string[]): RowOf<L>[] =>
  texts.map((text) => JSON.parse(text) as RowOf<L>);

export const changeRow = (texts: readonly string[], id: string, change: Record<string, string>): string[] =>
  texts.map((text) => {
    const row = JSON.parse(text) as { id: string };
    return row.id === id ? JSON.stringify({ ...row, ...change }) : text;
  });

export function valuesOf({
  draft,
  leadId,
  validUntil,
}: {
  draft: ProposalDraft;
  leadId: string | null;
  validUntil: IsoDate | null;
}): EditorValues {
  const { monthly } = draft;
  return {
    title: draft.title,
    model: draft.model,
    locale: draft.locale,
    summary: draft.summary,
    leadId: leadId ?? '',
    validUntil: validUntil ?? '',
    headings: packRows(draft.headings.map(({ id, title, unit }) => ({ id, title, unit: unit ?? '' }))),
    scope: packRows(draft.scope.map(({ id, headingId, text }) => ({ id, headingId, text }))),
    exclusions: packRows(draft.exclusions.map(({ id, text }) => ({ id, text }))),
    lines: packRows(
      draft.lines.map(({ id, unit, kind, billing, description, amount }) => ({
        id,
        unit: unit ?? '',
        kind,
        billing,
        description,
        amount: rupiahText(amount),
      })),
    ),
    milestones: packRows(draft.milestones.map(({ id, title, dueOn }) => ({ id, title, dueOn: dueOn ?? '' }))),
    installments: packRows(
      draft.installments.map(({ id, label, amount, milestoneId, dueOn }) => ({
        id,
        label,
        amount: rupiahText(amount),
        when: milestoneId ?? (dueOn ? ON_DATE : ''),
        dueOn: dueOn ?? '',
      })),
    ),
    monthly: monthly !== null,
    'monthly.startsOn': monthly?.startsOn ?? '',
    'monthly.months': monthly?.months?.toString() ?? '',
    'monthly.issueDay': monthly?.issueDay.toString() ?? '1',
    assumptions: draft.assumptions,
  };
}

type AmountOf<A> = (text: string) => A;
type NumberOf<N> = (text: string) => N;

/** The draft of a form, with its texts turned into amounts and numbers by the caller. */
function draftOf<A, N>(values: EditorValues, amountOf: AmountOf<A>, numberOf: NumberOf<N>) {
  const headings = rowsOf('headings', values.headings).map((row) => ({ ...row, unit: row.unit || null }));
  const lines = rowsOf('lines', values.lines).map((row) => ({ ...row, unit: row.unit || null, amount: amountOf(row.amount) }));
  return {
    title: values.title,
    model: values.model as Model,
    locale: values.locale as ProposalDraft['locale'],
    units: unitsOfDraft({ headings, lines }),
    summary: values.summary,
    headings,
    scope: rowsOf('scope', values.scope),
    exclusions: rowsOf('exclusions', values.exclusions),
    lines,
    milestones: rowsOf('milestones', values.milestones).map((row) => ({ ...row, dueOn: row.dueOn || null })),
    installments: rowsOf('installments', values.installments).map(({ id, label, amount, when, dueOn }) => ({
      id,
      label,
      amount: amountOf(amount),
      milestoneId: when === '' || when === ON_DATE ? null : when,
      // A date that was chosen but not filled in goes along empty, so that the server asks for it.
      dueOn: when === ON_DATE ? dueOn : null,
    })),
    monthly: values.monthly
      ? {
          startsOn: values['monthly.startsOn'] || null,
          months: values['monthly.months'].trim() === '' ? null : numberOf(values['monthly.months']),
          issueDay: numberOf(values['monthly.issueDay']),
        }
      : null,
    assumptions: values.assumptions,
  };
}

export const wholeNumber = (text: string) => (/^\d{1,9}$/.test(text.trim()) ? Number(text) : null);

/** What a save sends. What is not one clear number goes along as text, to be refused at its field. */
export function toInput(values: EditorValues, clientId: string) {
  return {
    clientId,
    leadId: values.leadId || null,
    validUntil: values.validUntil || null,
    draft: draftOf(
      values,
      (text) => rupiahValue(text) ?? 0,
      (text) => wholeNumber(text) ?? text,
    ),
  };
}

/** Null when it is not one clear amount that the server takes. An empty field counts as 0. */
export function readAmount(text: string): number | null {
  const amount = text.trim() === '' ? 0 : parseRupiah(text);
  return rupiahSchema.safeParse(amount).success ? amount : null;
}

/** The draft as it stands, for the same checks as the server. What cannot be read counts as 0. */
export const readDraft = (values: EditorValues): ProposalDraft =>
  draftOf(
    values,
    (text) => readAmount(text) ?? 0,
    (text) => wholeNumber(text) ?? 0,
  );

export type Part = { total: number; passthrough: number };
export type Money = {
  once: Part;
  monthly: Part;
  installments: number;
  /** Of the one-time total, not yet in an installment. Negative when the installments are too much. */
  left: number;
  /** How many amounts are left out because they cannot be read. */
  unreadable: number;
};

export function moneyOfDraft({ lines, installments }: Pick<ProposalDraft, 'lines' | 'installments'>): Omit<Money, 'unreadable'> {
  const partOf = (billing: 'sekali' | 'bulanan'): Part => {
    const { once, monthly, passthrough } = proposalTotals({ lines: lines.filter((row) => row.billing === billing) });
    return { total: once + monthly, passthrough };
  };
  const once = partOf('sekali');
  const billed = installments.reduce((sum, { amount }) => sum + amount, 0);
  return { once, monthly: partOf('bulanan'), installments: billed, left: once.total - billed };
}

export function moneyOf(values: EditorValues): Money {
  const amounts = [...rowsOf('lines', values.lines), ...rowsOf('installments', values.installments)];
  const unreadable = amounts.filter(({ amount }) => readAmount(amount) === null).length;
  return { ...moneyOfDraft(readDraft(values)), unreadable };
}

/** Swaps a row with the one before or after it, or with the next one of the same `group`. */
export function moveRow(texts: readonly string[], id: string, step: -1 | 1, group?: string): string[] {
  const rows = texts.map((text) => JSON.parse(text) as Record<string, string>);
  const from = rows.findIndex((row) => row.id === id);
  let to = from + step;
  while (group && rows[to] && rows[to]![group] !== rows[from]![group]) to += step;
  if (from < 0 || !rows[to]) return [...texts];
  const moved = [...texts];
  [moved[from], moved[to]] = [moved[to]!, moved[from]!];
  return moved;
}

/** A heading takes its rows along. */
export const removeHeading = ({ headings, scope }: Pick<EditorValues, 'headings' | 'scope'>, id: string) => ({
  headings: headings.filter((_, index) => rowsOf('headings', headings)[index]!.id !== id),
  scope: scope.filter((_, index) => rowsOf('scope', scope)[index]!.headingId !== id),
});

/** Without its milestone an installment is billed on approval. `released` names those, to say so. */
export function removeMilestone({ milestones, installments }: Pick<EditorValues, 'milestones' | 'installments'>, id: string) {
  const affected = rowsOf('installments', installments).filter(({ when }) => when === id);
  return {
    milestones: milestones.filter((_, index) => rowsOf('milestones', milestones)[index]!.id !== id),
    installments: affected.reduce((texts, row) => changeRow(texts, row.id, { when: '' }), installments),
    released: affected.map(({ label }) => label),
  };
}
