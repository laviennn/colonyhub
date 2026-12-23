import { renewalInputSchema } from '@colonyhub/content/business';
import { getRenewal, saveRenewal } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const GET = businessRoute({
  menu: 'clients',
  action: 'view',
  handler: async ({ params }) => {
    const renewal = await getRenewal(params.id!);
    return renewal ? { ok: true, value: renewal } : { ok: false, reason: 'not_found' };
  },
});

export const PATCH = businessRoute({
  menu: 'clients',
  action: 'edit',
  schema: changeBody(renewalInputSchema),
  handler: async ({ params, input, actor }) =>
    saveRenewal({ ...input.patch, id: params.id!, expectedRevision: input.expectedRevision }, actor, input.operationId),
});
