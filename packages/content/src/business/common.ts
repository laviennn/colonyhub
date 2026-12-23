import { z } from 'zod';

/** A business date as `YYYY-MM-DD`, in Jakarta time. */
export type IsoDate = string;
/** A calendar month as `YYYY-MM`. */
export type Period = string;

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/;
// Western Indonesia Time has no daylight saving.
const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

function daysInMonth(period: Period): number {
  const [year, month] = period.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isPeriod(value: string): boolean {
  return PERIOD_RE.test(value);
}

function isIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const day = Number(value.slice(8));
  return day >= 1 && day <= daysInMonth(value.slice(0, 7));
}

function assertPeriod(period: Period): void {
  if (!isPeriod(period)) throw new RangeError('Expected a month as YYYY-MM.');
}

function assertIsoDate(date: IsoDate): void {
  if (!isIsoDate(date)) throw new RangeError('Expected a date as YYYY-MM-DD.');
}

/** A year outside this range is a typing mistake, and Postgres has no year 0000 at all. */
function isPlausibleYear(value: string): boolean {
  const year = Number(value.slice(0, 4));
  return year >= 2000 && year <= 2100;
}

export const isoDateSchema: z.ZodType<IsoDate> = z
  .string()
  .refine((value) => isIsoDate(value) && isPlausibleYear(value), 'The date is not valid.');
export const periodSchema: z.ZodType<Period> = z
  .string()
  .refine((value) => isPeriod(value) && isPlausibleYear(value), 'The month is not valid.');

export function todayJakarta(now: Date = new Date()): IsoDate {
  return new Date(now.getTime() + JAKARTA_OFFSET_MS).toISOString().slice(0, 10);
}

export function periodOf(date: IsoDate): Period {
  assertIsoDate(date);
  return date.slice(0, 7);
}

export function shiftPeriod(period: Period, months: number): Period {
  assertPeriod(period);
  const [year, month] = period.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 7);
}

export function periodRange(period: Period): { start: IsoDate; end: IsoDate } {
  return { start: clampDay(period, 1), end: clampDay(period, 31) };
}

/** That day of the month, or the last day when the month is shorter. */
export function clampDay(period: Period, day: number): IsoDate {
  assertPeriod(period);
  if (!Number.isInteger(day) || day < 1) throw new RangeError('Expected a day of the month from 1.');
  return `${period}-${String(Math.min(day, daysInMonth(period))).padStart(2, '0')}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A month is the same day of that month, or its last day when the month is shorter. */
export function shiftDate(date: IsoDate, by: { days: number } | { months: number }): IsoDate {
  assertIsoDate(date);
  if ('months' in by) return clampDay(shiftPeriod(periodOf(date), by.months), Number(date.slice(8)));
  return new Date(Date.parse(date) + by.days * DAY_MS).toISOString().slice(0, 10);
}

/** The Monday and the Sunday of the week this day is in. */
export function weekOf(date: IsoDate): { start: IsoDate; end: IsoDate } {
  assertIsoDate(date);
  const sinceMonday = (new Date(date).getUTCDay() + 6) % 7;
  return { start: shiftDate(date, { days: -sinceMonday }), end: shiftDate(date, { days: 6 - sinceMonday }) };
}

/** Negative when `to` is earlier than `from`. */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  assertIsoDate(from);
  assertIsoDate(to);
  return (Date.parse(to) - Date.parse(from)) / DAY_MS;
}

/** The last millisecond of that day in Jakarta. */
export function endOfDayJakarta(date: IsoDate): Date {
  assertIsoDate(date);
  return new Date(`${date}T23:59:59.999+07:00`);
}

/** 1 day, 2 days. For the English texts of the Command Center. */
export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

/** The service slugs of the public site. */
export const UNIT_SLUGS = [
  'strategy',
  'creative',
  'web-development',
  'growth',
  'social',
  'data-analytics',
] as const;
export type UnitSlug = (typeof UNIT_SLUGS)[number];

export type Model = 'seed' | 'grow' | 'scale';

/** Which units each model involves, as the public site describes them. */
export const MODEL_UNITS: Record<Model, readonly UnitSlug[]> = {
  seed: ['strategy', 'creative', 'web-development'],
  grow: ['growth', 'social', 'data-analytics'],
  scale: UNIT_SLUGS,
};

/** Where a lead came from. WhatsApp and email are channels, recorded on the activity instead. */
export const LEAD_SOURCES = ['instagram', 'artikel', 'iklan', 'referensi', 'pencarian', 'lainnya'] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

function isPlainHttpsUrl(value: string): boolean {
  // The URL parser drops line breaks and repairs missing slashes, so check the text itself first.
  if (!/^https:\/\/[^\s/]/i.test(value) || /[\s\u0000-\u001f\u007f]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

export const httpsUrlSchema: z.ZodType<string> = z
  .string()
  .trim()
  .max(2048, 'Links can have at most 2,048 characters.')
  .refine(isPlainHttpsUrl, 'Links must start with https:// and must not contain a username or password.');

/** Made by the client once per intent and sent again on a retry, so a repeat has no second effect. */
export const operationIdSchema: z.ZodType<string> = z
  .string()
  .refine((value) => /^[A-Za-z0-9_-]{8,80}$/.test(value), 'The operation code is not valid.');
