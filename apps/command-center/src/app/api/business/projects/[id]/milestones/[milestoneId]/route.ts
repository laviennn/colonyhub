import { milestoneInputSchema } from '@colonyhub/content/business';
import { saveMilestone } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const PATCH = businessRoute({
  menu: 'projects',
  action: 'edit',
  schema: changeBody(milestoneInputSchema),
  handler: async ({ params, input: { patch, expectedRevision, operationId }, actor, can }) =>
    saveMilestone(
      { ...patch, id: params.milestoneId!, projectId: params.id!, expectedRevision },
      { canSeeMoney: can('finance', 'view') },
      actor,
      operationId,
    ),
});
