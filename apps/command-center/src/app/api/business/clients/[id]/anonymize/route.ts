import { operationIdSchema, z } from '@colonyhub/content/business';
import { anonymizeClient } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'clients',
  action: 'delete',
  schema: z.object({ operationId: operationIdSchema }).strict(),
  handler: async ({ params, input, actor }) => anonymizeClient(params.id!, actor, input.operationId),
});
