import { contentReviewRequestSchema } from '@colonyhub/content/business';
import { requestContentReview } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

/** `rawToken` is in the first answer only. */
export const POST = businessRoute({
  menu: 'content-calendar',
  action: 'publish',
  schema: createBody(contentReviewRequestSchema),
  handler: async ({ input, actor }) => created(await requestContentReview(input.input, actor, input.operationId)),
});
