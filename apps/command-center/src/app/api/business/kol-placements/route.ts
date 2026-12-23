import { placementInputSchema } from '@colonyhub/content/business';
import { savePlacement } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'kol',
  action: 'create',
  schema: createBody(placementInputSchema),
  handler: async ({ input, actor }) => created(await savePlacement(input.input, actor, input.operationId)),
});
