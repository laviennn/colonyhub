import {
  PROPOSAL_MESSAGES,
  validateProposalForSend,
  type IsoDate,
  type UnitSlug,
} from '@colonyhub/content/business';
import { UNIT_LABELS } from '../shared/labels';
import { ON_DATE, readAmount, readDraft, rowsOf, wholeNumber, type EditorValues } from './draft-form';

/** The parts of the editor by the first word of a path, under the name their heading has. */
export const PLACES: Record<string, string> = {
  title: 'Judul',
  leadId: 'Prospek',
  validUntil: 'Berlaku sampai',
  units: 'Unit',
  model: 'Model',
  locale: 'Bahasa',
  summary: 'Ringkasan',
  scope: 'Cakupan',
  exclusions: 'Tidak termasuk',
  lines: 'Harga',
  milestones: 'Milestone',
  installments: 'Termin',
  monthly: 'Tagihan bulanan',
  assumptions: 'Asumsi',
};

/** A row of the scope as people count it: per unit, because the screen shows it per unit. */
export function scopeRowName(scope: readonly { unit: UnitSlug }[], index: number): string {
  const unit = scope[index]?.unit;
  if (!unit) return PLACES.scope!;
  return `${PLACES.scope} ${UNIT_LABELS[unit]} ${scope.slice(0, index + 1).filter((row) => row.unit === unit).length}`;
}

/** Where a path such as `lines.0.unit` is, in the words on the screen. */
export function placeOf(path: string, scope: readonly { unit: UnitSlug }[]): string {
  const [part = '', row] = path.split('.');
  const name = PLACES[part];
  if (!name) return 'Isian lain';
  if (row === undefined || !/^\d+$/.test(row)) return name;
  return part === 'scope' ? scopeRowName(scope, Number(row)) : `${name} ${Number(row) + 1}`;
}

const AMOUNT_UNCLEAR = 'Nominal ini tidak terbaca. Isi angka saja, contoh 250.000.';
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
    if (when === ON_DATE && !dueOn) problems[`installments.${index}.dueOn`] = 'Pilih tanggalnya.';
  });
  if (values.monthly) {
    const months = values['monthly.months'];
    if (months.trim() && !isBetween(months, 1, 120)) problems['monthly.months'] = 'Isi angka bulat dari 1 sampai 120.';
    if (!isBetween(values['monthly.issueDay'], 1, 31)) problems['monthly.issueDay'] = 'Isi angka bulat dari 1 sampai 31.';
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
