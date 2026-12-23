import { RETAINER_STATUSES, z } from '@colonyhub/content/business';
import { setRetainerStatus } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

/** An active one makes invoice drafts by itself, so this asks for `publish`. */
export const POST = businessRoute({
  menu: 'finance',
  action: 'publish',
  also: [{ menu: 'finance', action: 'view' }],
  schema: revisionBody.extend({ status: z.enum(RETAINER_STATUSES) }),
  handler: async ({ params, input, actor }) =>
    setRetainerStatus(params.id!, input.status, input.expectedRevision, actor, input.operationId),
});
