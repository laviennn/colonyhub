import { removeMilestone } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

/** It asks for `finance:view` whatever is stored, so a refusal does not tell whether there is an amount. */
export const POST = businessRoute({
  menu: 'projects',
  action: 'delete',
  also: [{ menu: 'finance', action: 'view' }],
  schema: revisionBody,
  handler: async ({ params, input: { expectedRevision, operationId }, actor }) =>
    removeMilestone({ projectId: params.id!, id: params.milestoneId!, expectedRevision }, actor, operationId),
});
