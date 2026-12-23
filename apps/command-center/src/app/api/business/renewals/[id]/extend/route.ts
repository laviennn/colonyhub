import { isoDateSchema, z } from '@colonyhub/content/business';
import { extendRenewal } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

/** Apart from a plain change, because the new date has to be later and the old one is kept in the audit. */
export const PATCH = businessRoute({
  menu: 'clients',
  action: 'edit',
  schema: changeBody(z.object({ expiresOn: isoDateSchema }).strict()),
  handler: async ({ params, input, actor }) =>
    extendRenewal(params.id!, input.patch.expiresOn, input.expectedRevision, actor, input.operationId),
});
