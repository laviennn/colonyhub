import type { ClientLocale } from './clients';
import type { IsoDate } from './common';

/* Dates on the pages that clients open, in the language of their link. */

const TAGS: Record<ClientLocale, string> = { en: 'en-GB', id: 'id-ID' };
const DAY = { day: 'numeric', month: 'long', year: 'numeric' } as const;

/** 5 January 2027. A business date has no time, so it is read and written in UTC to keep the day. */
export function clientDate(date: IsoDate, locale: ClientLocale): string {
  return new Intl.DateTimeFormat(TAGS[locale], { ...DAY, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}

/** 23 December 2026 at 14:05 (Jakarta time, WIB). */
export function clientMoment(moment: Date, locale: ClientLocale): string {
  const formatter = new Intl.DateTimeFormat(TAGS[locale], {
    ...DAY,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Jakarta',
  });
  const { day, month, year, hour, minute } = Object.fromEntries(
    formatter.formatToParts(moment).map(({ type, value }) => [type, value]),
  );
  return locale === 'id'
    ? `${day} ${month} ${year} pukul ${hour}.${minute} WIB`
    : `${day} ${month} ${year} at ${hour}:${minute} (Jakarta time, WIB)`;
}
