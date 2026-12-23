import { operationIdSchema, z } from '@colonyhub/content/business';
import { createInvoiceFromMilestone } from '@colonyhub/db';
import { businessRoute, created } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'finance',
  action: 'create',
  also: [{ menu: 'finance', action: 'view' }],
  schema: z.object({ operationId: operationIdSchema }).strict(),
  handler: async ({ params, input, actor }) =>
    created(await createInvoiceFromMilestone(params.id!, actor, input.operationId)),
});
