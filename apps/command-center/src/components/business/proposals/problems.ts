import {
  PROPOSAL_MESSAGES,
  validateProposalForSend,
  type IsoDate,
} from '@colonyhub/content/business';
import { ON_DATE, readAmount, readDraft, rowsOf, wholeNumber, type EditorValues } from './draft-form';

/** The parts of the editor by the first word of a path, under the name their heading has. */
export const PLACES: Record<string, string> = {
  title: 'Title',
  leadId: 'Lead',
  validUntil: 'Valid until',
  model: 'Model',
  locale: 'Language',
  summary: 'Summary',
  headings: 'Scope',
  scope: 'Scope',
  exclusions: 'Not included',
  lines: 'Prices',
  milestones: 'Milestones',
  installments: 'Installments',
  monthly: 'Monthly billing',
  assumptions: 'Assumptions',
};

/** One row of a list that has a plural heading. */
const ROW_NAMES: Record<string, string> = { headings: 'Heading', lines: 'Price', milestones: 'Milestone', installments: 'Installment' };

type Scope = { headings: readonly { id: string; title: string }[]; scope: readonly { headingId: string }[] };

export const headingName = (headings: Scope['headings'], index: number): string =>
  headings[index]?.title.trim() || `Heading ${index + 1}`;

/** A row of the scope as people count it: per heading, because the screen shows it per heading. */
export function scopeRowName({ headings, scope }: Scope, index: number): string {
  const headingId = scope[index]?.headingId;
  const heading = headings.findIndex(({ id }) => id === headingId);
  if (heading < 0) return PLACES.scope!;
  return `${headingName(headings, heading)}, row ${scope.slice(0, index + 1).filter((row) => row.headingId === headingId).length}`;
}

/** Where a path such as `lines.0.unit` is, in the words on the screen. */
export function placeOf(path: string, scope: Scope): string {
  const [part = '', row] = path.split('.');
  const name = PLACES[part];
  if (!name) return 'Other fields';
  if (row === undefined || !/^\d+$/.test(row)) return name;
  return part === 'scope' ? scopeRowName(scope, Number(row)) : `${ROW_NAMES[part] ?? name} ${Number(row) + 1}`;
}

const AMOUNT_UNCLEAR = 'This amount cannot be read. Enter digits only, for example 250.000.';
const isBetween = (text: string, min: number, max: number) => {
  const value = wholeNumber(text);
  return value !== null && value >= min && value <= max;
};

/** What a save would refuse, by path. */
function unsavable(values: EditorValues): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const list of ['lines', 'installments'] as const) {
    rowsOf(list, values[list]).forEach(({ amount }, index) => {
      if (readAmount(amount) === null) problems[`${list}.${index}.amount`] = AMOUNT_UNCLEAR;
    });
  }
  rowsOf('installments', values.installments).forEach(({ when, dueOn }, index) => {
    if (when === ON_DATE && !dueOn) problems[`installments.${index}.dueOn`] = 'Choose the date.';
  });
  if (values.monthly) {
    const months = values['monthly.months'];
    if (months.trim() && !isBetween(months, 1, 120)) problems['monthly.months'] = 'Enter a whole number from 1 to 120.';
    if (!isBetween(values['monthly.issueDay'], 1, 31)) problems['monthly.issueDay'] = 'Enter a whole number from 1 to 31.';
  }
  return problems;
}

/** Everything that keeps the draft in the form from being sent: messages by the path of their field. */
export function sendProblems(values: EditorValues, today: IsoDate): Record<string, string> {
  const unclear = unsavable(values);
  const hasUnclearAmount = Object.values(unclear).includes(AMOUNT_UNCLEAR);
  const others = validateProposalForSend(readDraft(values), values.validUntil || null, today)
    // An amount that cannot be read counts as 0, so these would blame the wrong thing.
    .filter(({ code }) => !(hasUnclearAmount && (code === 'installments_mismatch' || code === 'amount_required')))
    .map(({ code, path }) => [path, PROPOSAL_MESSAGES[code]] as const);
  return { ...Object.fromEntries(others), ...unclear };
}
