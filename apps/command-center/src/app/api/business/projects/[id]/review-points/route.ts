import { reviewPointInputSchema } from '@colonyhub/content/business';
import { saveReviewPoint } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'projects',
  action: 'create',
  schema: createBody(reviewPointInputSchema),
  handler: async ({ params, input, actor }) =>
    created(await saveReviewPoint({ ...input.input, projectId: params.id! }, actor, input.operationId)),
});
