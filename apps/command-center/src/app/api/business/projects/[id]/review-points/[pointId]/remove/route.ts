import { removeReviewPoint } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'projects',
  action: 'delete',
  schema: revisionBody,
  handler: async ({ params, input: { expectedRevision, operationId }, actor }) =>
    removeReviewPoint({ projectId: params.id!, id: params.pointId!, expectedRevision }, actor, operationId),
});
