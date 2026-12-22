import { leadPatchSchema } from '@colonyhub/content/business';
import { getLead, updateLead } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const GET = businessRoute({
  menu: 'clients',
  action: 'view',
  handler: async ({ params }) => {
    const lead = await getLead(params.id!);
    return lead ? { ok: true, value: lead } : { ok: false, reason: 'not_found' };
  },
});

export const PATCH = businessRoute({
  menu: 'clients',
  action: 'edit',
  schema: changeBody(leadPatchSchema),
  handler: async ({ params, input, actor }) =>
    updateLead(params.id!, input.patch, input.expectedRevision, actor, input.operationId),
});
