import { projectPatchSchema } from '@colonyhub/content/business';
import { getProject, updateProject } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const GET = businessRoute({
  menu: 'projects',
  action: 'view',
  handler: async ({ params }) => {
    const detail = await getProject(params.id!);
    return detail ? { ok: true, value: detail } : { ok: false, reason: 'not_found' };
  },
});

/** Also moves it to another stage, pauses it and continues it. */
export const PATCH = businessRoute({
  menu: 'projects',
  action: 'edit',
  schema: changeBody(projectPatchSchema),
  handler: async ({ params, input, actor }) =>
    updateProject(params.id!, input.patch, input.expectedRevision, actor, input.operationId),
});
