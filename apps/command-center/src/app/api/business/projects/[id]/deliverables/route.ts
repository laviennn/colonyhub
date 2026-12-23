import { deliverableInputSchema } from '@colonyhub/content/business';
import { saveDeliverable } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'projects',
  action: 'create',
  schema: createBody(deliverableInputSchema),
  handler: async ({ params, input, actor }) =>
    created(await saveDeliverable({ ...input.input, projectId: params.id! }, actor, input.operationId)),
});
