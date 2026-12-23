import { cancelContentItem } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'content-calendar',
  action: 'delete',
  schema: revisionBody,
  handler: async ({ params, input, actor }) =>
    cancelContentItem(params.id!, input.expectedRevision, actor, input.operationId),
});
