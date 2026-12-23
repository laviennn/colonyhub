import { projectCloseSchema } from '@colonyhub/content/business';
import { closeProject } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

/** While anything is unfinished it answers `open_items` with the counts, to send back as `confirmOpenItems`. */
export const POST = businessRoute({
  menu: 'projects',
  action: 'edit',
  schema: revisionBody.extend(projectCloseSchema.shape),
  handler: async ({ params, input: { operationId, expectedRevision, ...input }, actor }) =>
    closeProject(params.id!, input, expectedRevision, actor, operationId),
});
