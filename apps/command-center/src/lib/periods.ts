import { periodOf, shiftDate, shiftPeriod, todayJakarta, z, type IsoDate, type Period } from '@colonyhub/content/business';

/** This month and the ones before it, three in total. */
export function recentMonths(): { from: Period; to: Period } {
  const to = periodOf(todayJakarta());
  return { from: shiftPeriod(to, -2), to };
}

/** The months without activity after which the privacy policy promises to anonymize. Nothing else is taken. */
export const inactiveSchema = z.literal('12');

/** Whoever was last active on this date or earlier counts as inactive. */
export function inactiveSince(months: z.output<typeof inactiveSchema>): IsoDate {
  return shiftDate(todayJakarta(), { months: -Number(months) });
}
