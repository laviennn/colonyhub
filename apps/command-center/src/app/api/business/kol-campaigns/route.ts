import { CAMPAIGN_STATUSES, campaignInputSchema, z } from '@colonyhub/content/business';
import { listCampaigns, saveCampaign } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

export const GET = businessRoute({
  menu: 'kol',
  action: 'view',
  schema: filterSchema({ clientId: z.string().uuid(), status: z.enum(CAMPAIGN_STATUSES) }),
  handler: async ({ input }) => ({ ok: true, value: await listCampaigns(input) }),
});

export const POST = businessRoute({
  menu: 'kol',
  action: 'create',
  schema: createBody(campaignInputSchema),
  handler: async ({ input, actor }) => created(await saveCampaign(input.input, actor, input.operationId)),
});
