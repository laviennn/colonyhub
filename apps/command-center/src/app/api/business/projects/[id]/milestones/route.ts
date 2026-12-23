import { milestoneInputSchema } from '@colonyhub/content/business';
import { saveMilestone } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'projects',
  action: 'create',
  schema: createBody(milestoneInputSchema),
  handler: async ({ params, input, actor, can }) =>
    created(
      await saveMilestone(
        { ...input.input, projectId: params.id! },
        { canSeeMoney: can('finance', 'view') },
        actor,
        input.operationId,
      ),
    ),
});
