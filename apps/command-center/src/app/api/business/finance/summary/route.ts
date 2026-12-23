import { FINANCE_MESSAGES, periodOf, periodSchema, todayJakarta } from '@colonyhub/content/business';
import { getCashflowSeries, getFinanceSummary } from '@colonyhub/db';
import { businessRoute, refuse } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

const CHART_MONTHS = 12;

/** The cards of a month, this one unless `period` says otherwise, and the twelve months up to it. */
export const GET = businessRoute({
  menu: 'finance',
  action: 'view',
  schema: filterSchema({ period: periodSchema }).omit({ q: true }),
  handler: async ({ input }) => {
    const today = todayJakarta();
    const period = input.period ?? periodOf(today);
    if (period > periodOf(today)) return refuse(422, 'future_period', FINANCE_MESSAGES.future_period);
    const [summary, series] = await Promise.all([getFinanceSummary(period, today), getCashflowSeries(period, CHART_MONTHS)]);
    return { ok: true, value: { ...summary, series } };
  },
});
