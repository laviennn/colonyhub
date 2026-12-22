import { leadActivitySchema } from '@colonyhub/content/business';
import { addLeadActivity } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'clients',
  action: 'create',
  schema: createBody(leadActivitySchema),
  handler: async ({ params, input, actor }) =>
    created(await addLeadActivity(params.id!, input.input, actor, input.operationId)),
});
