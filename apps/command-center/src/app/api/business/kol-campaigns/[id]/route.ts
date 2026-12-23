import { campaignInputSchema } from '@colonyhub/content/business';
import { getCampaign, saveCampaign } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const GET = businessRoute({
  menu: 'kol',
  action: 'view',
  handler: async ({ params }) => {
    const detail = await getCampaign(params.id!);
    return detail ? { ok: true, value: detail } : { ok: false, reason: 'not_found' };
  },
});

export const PATCH = businessRoute({
  menu: 'kol',
  action: 'edit',
  schema: changeBody(campaignInputSchema),
  handler: async ({ params, input, actor }) =>
    saveCampaign({ ...input.patch, id: params.id!, expectedRevision: input.expectedRevision }, actor, input.operationId),
});
