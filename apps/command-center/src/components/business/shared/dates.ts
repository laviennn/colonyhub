import { daysBetween, type IsoDate, type Period } from '@colonyhub/content/business';

// A business date has no time, so it is read and written in UTC to keep the day the same everywhere.
const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat('id-ID', { ...options, timeZone: 'UTC' });
  return (date: string) => formatter.format(new Date(`${date}T00:00:00Z`));
};

const long = format({ day: 'numeric', month: 'long', year: 'numeric' });
const short = format({ weekday: 'short', day: 'numeric', month: 'short' });
const month = format({ month: 'long', year: 'numeric' });

/** 8 Januari 2027 */
export const formatDate = (date: IsoDate): string => long(date);

/** Januari 2027 */
export const formatPeriod = (period: Period): string => month(`${period}-01`);

const moment = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Jakarta',
});

/** 23 Desember 2026 pukul 14.05 WIB, of a timestamp as the API gives it. */
export function formatMoment(timestamp: string): string {
  const parts = Object.fromEntries(moment.formatToParts(new Date(timestamp)).map(({ type, value }) => [type, value]));
  return `${parts.day} ${parts.month} ${parts.year} pukul ${parts.hour}.${parts.minute} WIB`;
}

const HALF_A_YEAR = 183;

/** Jum, 8 Jan. With the year when it is more than half a year away. */
export function formatDay(date: IsoDate, today: IsoDate): string {
  const isFar = Math.abs(daysBetween(today, date)) > HALF_A_YEAR;
  return isFar ? `${short(date)} ${date.slice(0, 4)}` : short(date);
}

export type DueState = { state: 'none' | 'late' | 'today' | 'later'; text: string };

/**
 * How a planned date stands today, in words, so a color can only add to it. "Terlambat 2 hari" stands
 * on its own; "hari ini", "besok" and a date follow what is planned: "Tindak lanjut besok".
 */
export function dueState(date: IsoDate | null, today: IsoDate): DueState {
  if (!date) return { state: 'none', text: 'Belum ada tanggal' };
  const days = daysBetween(today, date);
  if (days < 0) return { state: 'late', text: `Terlambat ${-days} hari` };
  if (days === 0) return { state: 'today', text: 'hari ini' };
  return { state: 'later', text: days === 1 ? 'besok' : formatDay(date, today) };
}
