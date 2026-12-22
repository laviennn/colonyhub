import { LEAD_SOURCES, LEAD_STAGES, quickLeadSchema, UNIT_SLUGS, z } from '@colonyhub/content/business';
import { createQuickLead, listLeads } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

export const GET = businessRoute({
  menu: 'clients',
  action: 'view',
  schema: filterSchema({
    stage: z.enum(LEAD_STAGES),
    source: z.enum(LEAD_SOURCES),
    unit: z.enum(UNIT_SLUGS),
    ownerId: z.string().uuid(),
  }),
  handler: async ({ input }) => ({ ok: true, value: await listLeads(input) }),
});

export const POST = businessRoute({
  menu: 'clients',
  action: 'create',
  schema: createBody(quickLeadSchema),
  handler: async ({ input, actor }) => created(await createQuickLead(input.input, actor, input.operationId)),
});
