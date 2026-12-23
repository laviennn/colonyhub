import { deliverableInputSchema } from '@colonyhub/content/business';
import { saveDeliverable } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const PATCH = businessRoute({
  menu: 'projects',
  action: 'edit',
  schema: changeBody(deliverableInputSchema),
  handler: async ({ params, input: { patch, expectedRevision, operationId }, actor }) =>
    saveDeliverable(
      { ...patch, id: params.deliverableId!, projectId: params.id!, expectedRevision },
      actor,
      operationId,
    ),
});
