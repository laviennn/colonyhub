import { removeProjectLink } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'projects',
  action: 'delete',
  schema: revisionBody,
  handler: async ({ params, input: { expectedRevision, operationId }, actor }) =>
    removeProjectLink({ projectId: params.id!, id: params.linkId!, expectedRevision }, actor, operationId),
});
