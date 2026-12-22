import { clientInputSchema } from '@colonyhub/content/business';
import { getClient, saveClient } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const GET = businessRoute({
  menu: 'clients',
  action: 'view',
  handler: async ({ params }) => {
    const detail = await getClient(params.id!);
    return detail ? { ok: true, value: detail } : { ok: false, reason: 'not_found' };
  },
});

export const PATCH = businessRoute({
  menu: 'clients',
  action: 'edit',
  schema: changeBody(clientInputSchema),
  handler: async ({ params, input, actor }) =>
    saveClient({ ...input.patch, id: params.id!, expectedRevision: input.expectedRevision }, actor, input.operationId),
});
