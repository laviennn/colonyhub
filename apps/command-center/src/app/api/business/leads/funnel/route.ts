import { periodSchema } from '@colonyhub/content/business';
import { leadSourceFunnel } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';
import { recentMonths } from '@/lib/periods';

/** The last three months, or the months asked for with `from` and `to`. */
export const GET = businessRoute({
  menu: 'clients',
  action: 'view',
  schema: filterSchema({ from: periodSchema, to: periodSchema }),
  handler: async ({ input }) => {
    const recent = recentMonths();
    const range = { from: input.from ?? recent.from, to: input.to ?? recent.to };
    return { ok: true, value: { ...range, rows: await leadSourceFunnel(range) } };
  },
});
