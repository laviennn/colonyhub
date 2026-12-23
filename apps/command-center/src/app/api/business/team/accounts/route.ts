import { z } from '@colonyhub/content/business';
import { listLinkableAccounts } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

/** Which account a member can be linked to: ids and names only. `memberId` adds the one it has. */
export const GET = businessRoute({
  menu: 'team',
  action: 'edit',
  schema: filterSchema({ memberId: z.string().uuid() }).omit({ q: true }),
  handler: async ({ input }) => ({ ok: true, value: await listLinkableAccounts(input) }),
});
