import { CONTENT_STATUSES, contentItemInputSchema, periodOf, periodSchema, todayJakarta, z } from '@colonyhub/content/business';
import { listContentItems, saveContentItem } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

/** Without `period` it is the current month. `unplanned=1` adds what has no date yet. */
export const GET = businessRoute({
  menu: 'content-calendar',
  action: 'view',
  schema: filterSchema({
    clientId: z.string().uuid(),
    period: periodSchema,
    status: z.enum(CONTENT_STATUSES),
    unplanned: z.literal('1'),
  }).omit({ q: true }),
  handler: async ({ input: { period = periodOf(todayJakarta()), unplanned, ...filter } }) => ({
    ok: true,
    value: await listContentItems({ ...filter, period, includeUnplanned: unplanned === '1' }),
  }),
});

export const POST = businessRoute({
  menu: 'content-calendar',
  action: 'create',
  schema: createBody(contentItemInputSchema),
  handler: async ({ input, actor }) => created(await saveContentItem(input.input, actor, input.operationId)),
});
