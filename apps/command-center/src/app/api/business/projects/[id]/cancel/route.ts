import { projectCancelSchema } from '@colonyhub/content/business';
import { cancelProject } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

/** For good. It asks with `open_items` when a milestone could never be billed afterwards. */
export const POST = businessRoute({
  menu: 'projects',
  action: 'delete',
  schema: revisionBody.extend(projectCancelSchema.shape),
  handler: async ({ params, input: { operationId, expectedRevision, ...input }, actor }) =>
    cancelProject(params.id!, input, expectedRevision, actor, operationId),
});
