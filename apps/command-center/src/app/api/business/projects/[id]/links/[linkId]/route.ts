import { projectLinkSchema } from '@colonyhub/content/business';
import { saveProjectLink } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const PATCH = businessRoute({
  menu: 'projects',
  action: 'edit',
  schema: changeBody(projectLinkSchema),
  handler: async ({ params, input: { patch, expectedRevision, operationId }, actor }) =>
    saveProjectLink(
      { ...patch, id: params.linkId!, projectId: params.id!, expectedRevision },
      actor,
      operationId,
    ),
});
