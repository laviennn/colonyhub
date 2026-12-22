import { periodOf, shiftPeriod, todayJakarta, type Period } from '@colonyhub/content/business';

/** This month and the ones before it, three in total. */
export function recentMonths(): { from: Period; to: Period } {
  const to = periodOf(todayJakarta());
  return { from: shiftPeriod(to, -2), to };
}
