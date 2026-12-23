import { cancelProposal } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'proposals',
  action: 'delete',
  schema: revisionBody,
  handler: async ({ params, input, actor }) =>
    cancelProposal(params.id!, input.expectedRevision, actor, input.operationId),
});
