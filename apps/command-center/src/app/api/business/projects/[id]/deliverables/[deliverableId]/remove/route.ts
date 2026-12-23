import { removeDeliverable } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'projects',
  action: 'delete',
  schema: revisionBody,
  handler: async ({ params, input: { expectedRevision, operationId }, actor }) =>
    removeDeliverable({ projectId: params.id!, id: params.deliverableId!, expectedRevision }, actor, operationId),
});
