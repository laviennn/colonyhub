import { formatRupiah, parseRupiah } from '@colonyhub/content/business';

/** An amount as the text of a form field; the label of the field says it is Rupiah. */
export const rupiahText = (amount: number | null): string => (amount === null ? '' : formatRupiah(amount).slice(2));

/**
 * The value of an amount field for a request: null when it is empty. A text that is not one clear amount
 * goes along as it is, so the server refuses it at the field instead of an amount getting lost.
 */
export function rupiahValue(text: string): number | string | null {
  return text.trim() === '' ? null : (parseRupiah(text) ?? text);
}
