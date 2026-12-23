import { cycleInputSchema } from '@colonyhub/content/business';
import { saveCycle } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'projects',
  action: 'create',
  schema: createBody(cycleInputSchema),
  handler: async ({ params, input, actor }) =>
    created(await saveCycle({ ...input.input, projectId: params.id! }, actor, input.operationId)),
});
