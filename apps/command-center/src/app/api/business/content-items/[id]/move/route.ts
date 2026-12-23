import { contentMoveSchema } from '@colonyhub/content/business';
import { moveContentItem } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

/** Asks with `needs_confirm` when the client has not approved it; send `confirmSkipApproval` back then. */
export const POST = businessRoute({
  menu: 'content-calendar',
  action: 'edit',
  schema: revisionBody.extend(contentMoveSchema.shape),
  handler: async ({ params, input: { operationId, expectedRevision, ...input }, actor }) =>
    moveContentItem(params.id!, input, expectedRevision, actor, operationId),
});
