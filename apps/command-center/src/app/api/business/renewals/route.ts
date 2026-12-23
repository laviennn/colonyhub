import { isoDateSchema, renewalInputSchema, z } from '@colonyhub/content/business';
import { listRenewals, saveRenewal } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

export const GET = businessRoute({
  menu: 'clients',
  action: 'view',
  // This list has no search, so a search text is refused rather than ignored.
  schema: filterSchema({ clientId: z.string().uuid(), before: isoDateSchema }).omit({ q: true }),
  handler: async ({ input }) => ({ ok: true, value: await listRenewals(input) }),
});

export const POST = businessRoute({
  menu: 'clients',
  action: 'create',
  schema: createBody(renewalInputSchema),
  handler: async ({ input, actor }) => created(await saveRenewal(input.input, actor, input.operationId)),
});
