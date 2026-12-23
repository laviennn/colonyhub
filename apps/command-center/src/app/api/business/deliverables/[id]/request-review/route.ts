import { z } from '@colonyhub/content/business';
import { requestDeliverableReview } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

/** `rawToken` is in the first answer only. `reviewPointId` is the planned moment it is sent for. */
export const POST = businessRoute({
  menu: 'projects',
  action: 'publish',
  schema: revisionBody.extend({ reviewPointId: z.string().uuid().nullable() }),
  handler: async ({ params, input: { operationId, ...input }, actor }) =>
    requestDeliverableReview({ ...input, deliverableId: params.id! }, actor, operationId),
});
