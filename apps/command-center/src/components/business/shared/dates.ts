import { daysBetween, plural, type IsoDate, type Period } from '@colonyhub/content/business';

// A business date has no time, so it is read and written in UTC to keep the day the same everywhere.
// Only the parts come from Intl: browsers and the server do not all join them with the same signs.
const partsOf = (formatter: Intl.DateTimeFormat, date: Date): Record<string, string> =>
  Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
  return (date: string) => partsOf(formatter, new Date(`${date}T00:00:00Z`));
};

const long = format({ day: 'numeric', month: 'long', year: 'numeric' });
const short = format({ weekday: 'short', day: 'numeric', month: 'short' });

/** 8 January 2027 */
export function formatDate(date: IsoDate): string {
  const { day, month, year } = long(date);
  return `${day} ${month} ${year}`;
}

/** January 2027 */
export function formatPeriod(period: Period): string {
  const { month, year } = long(`${period}-01`);
  return `${month} ${year}`;
}

const moment = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Jakarta',
});

/** 23 December 2026 at 14:05 WIB, of a timestamp as the API gives it. */
export function formatMoment(timestamp: string): string {
  const parts = partsOf(moment, new Date(timestamp));
  return `${parts.day} ${parts.month} ${parts.year} at ${parts.hour}:${parts.minute} WIB`;
}

const HALF_A_YEAR = 183;

/** Fri, 8 Jan. With the year when it is more than half a year away. */
export function formatDay(date: IsoDate, today: IsoDate): string {
  const isFar = Math.abs(daysBetween(today, date)) > HALF_A_YEAR;
  const { weekday, day, month } = short(date);
  return `${weekday}, ${day} ${month}${isFar ? ` ${date.slice(0, 4)}` : ''}`;
}

export type DueState = { state: 'none' | 'late' | 'today' | 'later'; text: string };

/**
 * How a planned date stands today, in words, so a color can only add to it. "2 days overdue" stands
 * on its own; "today", "tomorrow" and a date follow what is planned: "Follow up tomorrow".
 */
export function dueState(date: IsoDate | null, today: IsoDate): DueState {
  if (!date) return { state: 'none', text: 'No date yet' };
  const days = daysBetween(today, date);
  if (days < 0) return { state: 'late', text: `${plural(-days, 'day')} overdue` };
  if (days === 0) return { state: 'today', text: 'today' };
  return { state: 'later', text: days === 1 ? 'tomorrow' : formatDay(date, today) };
}
