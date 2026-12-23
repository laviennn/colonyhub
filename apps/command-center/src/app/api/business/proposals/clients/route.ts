import { listClientNames } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

/** Whom a new proposal can be for: ids and names only, because it does not ask for `clients:view`. */
export const GET = businessRoute({
  menu: 'proposals',
  action: 'create',
  schema: filterSchema({}),
  handler: async ({ input }) => ({ ok: true, value: await listClientNames(input) }),
});
