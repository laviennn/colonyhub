import { BREAKDOWNS, FINANCE_MESSAGES, periodOf, periodSchema, todayJakarta, z } from '@colonyhub/content/business';
import { getBreakdown } from '@colonyhub/db';
import { businessRoute, refuse } from '@/lib/business-route';

export const GET = businessRoute({
  menu: 'finance',
  action: 'view',
  schema: z.object({ period: periodSchema, by: z.enum(BREAKDOWNS) }).strict(),
  handler: async ({ input: { period, by } }) =>
    period > periodOf(todayJakarta())
      ? refuse(422, 'future_period', FINANCE_MESSAGES.future_period)
      : { ok: true, value: await getBreakdown(period, by) },
});
