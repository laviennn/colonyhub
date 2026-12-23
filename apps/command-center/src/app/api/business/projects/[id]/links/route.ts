import { projectLinkSchema } from '@colonyhub/content/business';
import { saveProjectLink } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'projects',
  action: 'create',
  schema: createBody(projectLinkSchema),
  handler: async ({ params, input, actor }) =>
    created(await saveProjectLink({ ...input.input, projectId: params.id! }, actor, input.operationId)),
});
