import { formatRupiah, type Compared, type Period } from '@colonyhub/content/business';

/* How amounts are written on the overview. What they are is worked out by the database alone. */

const month = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
/** Feb */
export const shortMonth = (period: Period): string => month.format(new Date(`${period}-01T00:00:00Z`));

/** 23.0% */
export const percentText = (percent: number): string => 
  `${Math.abs(percent).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const signOf = (value: number) => (value > 0 ? '+' : value < 0 ? '−' : '');

/** The difference in words and with a sign, so that no colour is needed to read it. */
export function comparisonText({ deltaAmount, deltaPercent }: Compared, previous: Period): { amount: string; detail: string } {
  const before = `from ${shortMonth(previous)}`;
  if (deltaAmount === 0) return { amount: 'No change', detail: `same as ${shortMonth(previous)}` };
  return {
    amount: `${deltaAmount > 0 ? 'Up +' : 'Down '}${formatRupiah(deltaAmount)}`,
    detail: deltaPercent === null ? before : `${signOf(deltaPercent)}${percentText(deltaPercent)} ${before}`,
  };
}

/** The top of the chart: a round number that every bar fits under. */
export function chartTop(values: readonly number[]): number {
  const most = Math.max(0, ...values);
  if (most === 0) return 1_000_000;
  const power = 10 ** Math.floor(Math.log10(most));
  return [1, 2, 4, 6, 8, 10].map((step) => step * power).find((top) => top >= most)!;
}

const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
/** 12.5M, for the axis only. */
export function shortAmount(amount: number): string {
  const [size, name] = amount >= 1e9 ? [1e9, 'B'] : amount >= 1e6 ? [1e6, 'M'] : amount >= 1e3 ? [1e3, 'K'] : [1, ''];
  return `${decimal.format(amount / size)}${name}`;
}
