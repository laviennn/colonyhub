import { requestPortfolioPermission } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

/** `rawToken` is in the first answer only. What still has to be filled in comes as `issues`, by field. */
export const POST = businessRoute({
  menu: 'portfolio',
  action: 'publish',
  schema: revisionBody,
  handler: async ({ params, input, actor }) =>
    requestPortfolioPermission(params.id!, input.expectedRevision, actor, input.operationId),
});
