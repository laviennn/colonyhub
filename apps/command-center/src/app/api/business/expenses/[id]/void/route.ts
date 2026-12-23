import { reasonSchema } from '@colonyhub/content/business';
import { voidExpense } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'finance',
  action: 'delete',
  also: [{ menu: 'finance', action: 'view' }],
  schema: revisionBody.extend({ reason: reasonSchema }),
  handler: async ({ params, input, actor }) =>
    voidExpense(params.id!, input.reason, input.expectedRevision, actor, input.operationId),
});
