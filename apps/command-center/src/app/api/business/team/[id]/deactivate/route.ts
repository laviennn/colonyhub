import { deactivateTeamMember } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'team',
  action: 'delete',
  schema: revisionBody,
  handler: async ({ params, input, actor }) =>
    deactivateTeamMember(params.id!, input.expectedRevision, actor, input.operationId),
});
