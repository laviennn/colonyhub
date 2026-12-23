import { completeMilestone } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'projects',
  action: 'edit',
  schema: revisionBody,
  handler: async ({ params, input: { expectedRevision, operationId }, actor }) =>
    completeMilestone({ projectId: params.id!, id: params.milestoneId!, expectedRevision }, actor, operationId),
});
