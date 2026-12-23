import { operationIdSchema, z } from '@colonyhub/content/business';
import { anonymizeKol } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'kol',
  action: 'delete',
  schema: z.object({ operationId: operationIdSchema }).strict(),
  handler: async ({ params, input, actor }) => anonymizeKol(params.id!, actor, input.operationId),
});
