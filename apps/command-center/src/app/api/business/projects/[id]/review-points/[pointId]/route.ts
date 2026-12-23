import { reviewPointInputSchema } from '@colonyhub/content/business';
import { saveReviewPoint } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const PATCH = businessRoute({
  menu: 'projects',
  action: 'edit',
  schema: changeBody(reviewPointInputSchema),
  handler: async ({ params, input: { patch, expectedRevision, operationId }, actor }) =>
    saveReviewPoint(
      { ...patch, id: params.pointId!, projectId: params.id!, expectedRevision },
      actor,
      operationId,
    ),
});
