import { operationIdSchema, reasonSchema, z } from '@colonyhub/content/business';
import { voidPayment } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'finance',
  action: 'delete',
  also: [{ menu: 'finance', action: 'view' }],
  schema: z.object({ operationId: operationIdSchema, reason: reasonSchema }).strict(),
  handler: async ({ params, input, actor }) => voidPayment(params.id!, input.reason, actor, input.operationId),
});
