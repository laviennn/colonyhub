import {
  invoiceTotals,
  parseRupiah,
  type InvoiceLineInput,
  type LineKind,
} from '@colonyhub/content/business';
import { rupiahText } from '../shared/rupiah-input';

/** A line of an invoice or a retainer as the form holds it. The names are those of the server. */
export type LineRow = {
  id: string;
  kind: LineKind;
  unit: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discount: string;
};

export const AMOUNT_HELP = 'Nominal ini tidak terbaca. Tulis seperti 1.500.000.';

export const EMPTY_LINE: LineRow = {
  id: 'baris-1',
  kind: 'jasa',
  unit: '',
  description: '',
  quantity: '1',
  unitPrice: '',
  discount: '',
};

/** Lines without an id get one that is the same on the server and in the browser. */
export const packLines = (lines: readonly (InvoiceLineInput & { id?: string })[]): string[] =>
  lines.map(({ id, kind, unit, description, quantity, unitPrice, discount }, index) =>
    JSON.stringify({
      id: id ?? `baris-${index + 1}`,
      kind,
      unit: unit ?? '',
      description,
      quantity: String(quantity),
      unitPrice: rupiahText(unitPrice),
      discount: discount === 0 ? '' : rupiahText(discount),
    } satisfies LineRow),
  );

export const readLines = (texts: readonly string[]): LineRow[] => texts.map((text) => JSON.parse(text) as LineRow);

export const changeLine = (texts: readonly string[], id: string, change: Partial<LineRow>): string[] =>
  readLines(texts).map((row) => JSON.stringify(row.id === id ? { ...row, ...change } : row));

const amountOf = (text: string) => (text.trim() === '' ? 0 : parseRupiah(text));
const quantityOf = (text: string) => (/^\d{1,6}$/.test(text.trim()) ? Number(text) : null);

/** What the form can say without the server, by the path of the field. */
export function lineIssues(texts: readonly string[]): Record<string, string> {
  const issues: Record<string, string> = {};
  readLines(texts).forEach((row, index) => {
    if (!row.description.trim()) issues[`lines.${index}.description`] = 'Wajib diisi.';
    if (row.kind === 'jasa' && !row.unit) issues[`lines.${index}.unit`] = 'Pilih unit untuk baris jasa ini.';
    if (!quantityOf(row.quantity)) issues[`lines.${index}.quantity`] = 'Isi angka mulai dari 1.';
    if (amountOf(row.unitPrice) === null) issues[`lines.${index}.unitPrice`] = AMOUNT_HELP;
    if (amountOf(row.discount) === null) issues[`lines.${index}.discount`] = AMOUNT_HELP;
  });
  return issues;
}

/** For the API. Call it only when `lineIssues` has nothing to say. */
export const toLines = (texts: readonly string[]) =>
  readLines(texts).map(({ kind, unit, description, quantity, unitPrice, discount }) => ({
    kind,
    unit: (unit || null) as InvoiceLineInput['unit'],
    description,
    quantity: quantityOf(quantity) ?? 0,
    unitPrice: amountOf(unitPrice) ?? 0,
    discount: amountOf(discount) ?? 0,
  }));

/** Null while an amount cannot be read or a discount is larger than its line. */
export function totalsOfLines(texts: readonly string[]): ReturnType<typeof invoiceTotals> | null {
  const isReadable = readLines(texts).every(
    ({ quantity, unitPrice, discount }) =>
      quantityOf(quantity) !== null && amountOf(unitPrice) !== null && amountOf(discount) !== null,
  );
  if (!isReadable) return null;
  try {
    return invoiceTotals(toLines(texts));
  } catch {
    return null;
  }
}
