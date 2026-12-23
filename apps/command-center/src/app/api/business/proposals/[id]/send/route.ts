import { sendProposal } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

/** `rawToken` is in the first answer only. What still has to be filled in comes as `issues`, by field. */
export const POST = businessRoute({
  menu: 'proposals',
  action: 'publish',
  openAmounts: true,
  schema: revisionBody,
  handler: async ({ params, input, actor }) =>
    sendProposal(params.id!, input.expectedRevision, actor, input.operationId),
});
