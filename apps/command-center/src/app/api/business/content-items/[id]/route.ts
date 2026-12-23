import { contentItemInputSchema } from '@colonyhub/content/business';
import { getContentItem, saveContentItem } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const GET = businessRoute({
  menu: 'content-calendar',
  action: 'view',
  handler: async ({ params }) => {
    const item = await getContentItem(params.id!);
    return item ? { ok: true, value: item } : { ok: false, reason: 'not_found' };
  },
});

export const PATCH = businessRoute({
  menu: 'content-calendar',
  action: 'edit',
  schema: changeBody(contentItemInputSchema),
  handler: async ({ params, input, actor }) =>
    saveContentItem({ ...input.patch, id: params.id!, expectedRevision: input.expectedRevision }, actor, input.operationId),
});
