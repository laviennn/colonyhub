import { listClientNames } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

/** Ids and names only, because it does not ask for `clients:view`. */
export const GET = businessRoute({
  menu: 'content-calendar',
  action: 'view',
  schema: filterSchema({}),
  handler: async ({ input }) => ({ ok: true, value: await listClientNames(input) }),
});
