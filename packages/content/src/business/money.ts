import { z } from 'zod';

/** Amounts are whole Rupiah, as integers. */
const MAX_RUPIAH = 1_000_000_000_000;

export const rupiahSchema: z.ZodType<number> = z
  .number()
  .int('The amount must be a whole number.')
  .min(0, 'The amount cannot be negative.')
  .max(MAX_RUPIAH, 'The amount can be at most Rp1.000.000.000.000.');

export function formatRupiah(amount: number): string {
  if (!Number.isSafeInteger(amount)) throw new RangeError('Expected a whole Rupiah amount.');
  const digits = String(Math.abs(amount)).replace(/\B(?=(\d{3})+$)/g, '.');
  return `${amount < 0 ? '−' : ''}Rp${digits}`;
}

/** Reads a typed amount such as `Rp 1.500.000`. Anything that could mean two amounts gives null. */
export function parseRupiah(input: string): number | null {
  const match = /^(?:rp\.?\s*)?([1-9]\d{0,2}(?:\.\d{3})+|\d+)$/i.exec(input.trim());
  if (!match) return null;
  const amount = Number(match[1]!.replaceAll('.', ''));
  return Number.isSafeInteger(amount) ? amount : null;
}

/**
 * Splits `amount` over lines in proportion to what remains on each. The Rupiah lost to rounding go
 * one by one to the largest fractions, and to the earlier line when those are equal.
 */
export function allocateProRata(remaining: readonly number[], amount: number): number[] {
  if (![...remaining, amount].every((value) => Number.isSafeInteger(value) && value >= 0)) {
    throw new RangeError('Amounts must be whole and not negative.');
  }
  const total = remaining.reduce((sum, value) => sum + BigInt(value), 0n);
  if (BigInt(amount) > total) throw new RangeError('The amount is larger than what remains.');
  if (amount === 0) return remaining.map(() => 0);

  const shares = remaining.map((value, index) => {
    const product = BigInt(amount) * BigInt(value);
    return { index, part: product / total, fraction: product % total };
  });
  const left = Number(BigInt(amount) - shares.reduce((sum, share) => sum + share.part, 0n));
  const topUp = new Set(
    [...shares]
      .sort((a, b) => (a.fraction === b.fraction ? a.index - b.index : a.fraction > b.fraction ? -1 : 1))
      .slice(0, left)
      .map((share) => share.index),
  );
  return shares.map((share) => Number(share.part) + (topUp.has(share.index) ? 1 : 0));
}
