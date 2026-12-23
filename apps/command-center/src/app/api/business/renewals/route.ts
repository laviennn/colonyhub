import { isoDateSchema, renewalInputSchema, z } from '@colonyhub/content/business';
import { listRenewals, listRetainerContracts, saveRenewal } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

/** `contracts` are active retainers with an end date. They have no amounts, and are changed in Finance. */
export const GET = businessRoute({
  menu: 'clients',
  action: 'view',
  // This list has no search, so a search text is refused rather than ignored.
  schema: filterSchema({ clientId: z.string().uuid(), before: isoDateSchema }).omit({ q: true }),
  handler: async ({ input }) => {
    const [renewals, contracts] = await Promise.all([listRenewals(input), listRetainerContracts(input)]);
    return { ok: true, value: { ...renewals, contracts } };
  },
});

export const POST = businessRoute({
  menu: 'clients',
  action: 'create',
  schema: createBody(renewalInputSchema),
  handler: async ({ input, actor }) => created(await saveRenewal(input.input, actor, input.operationId)),
});
