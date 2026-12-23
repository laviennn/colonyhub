import { cycleInputSchema } from '@colonyhub/content/business';
import { saveCycle } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const PATCH = businessRoute({
  menu: 'projects',
  action: 'edit',
  schema: changeBody(cycleInputSchema),
  handler: async ({ params, input: { patch, expectedRevision, operationId }, actor }) =>
    saveCycle(
      { ...patch, id: params.cycleId!, projectId: params.id!, expectedRevision },
      actor,
      operationId,
    ),
});
