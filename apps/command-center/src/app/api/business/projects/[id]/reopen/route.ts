import { reopenProject } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'projects',
  action: 'edit',
  schema: revisionBody,
  handler: async ({ params, input, actor }) =>
    reopenProject(params.id!, input.expectedRevision, actor, input.operationId),
});
