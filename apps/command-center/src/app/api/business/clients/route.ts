import { CLIENT_STAGES, clientInputSchema, z } from '@colonyhub/content/business';
import { listClients, saveClient } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';
import { inactiveSchema, inactiveSince } from '@/lib/periods';

export const GET = businessRoute({
  menu: 'clients',
  action: 'view',
  schema: filterSchema({ stage: z.enum(CLIENT_STAGES), inactive: inactiveSchema }),
  handler: async ({ input: { inactive, ...filter } }) => ({
    ok: true,
    value: await listClients({ ...filter, inactiveSince: inactive && inactiveSince(inactive) }),
  }),
});

export const POST = businessRoute({
  menu: 'clients',
  action: 'create',
  schema: createBody(clientInputSchema),
  handler: async ({ input, actor }) => created(await saveClient(input.input, actor, input.operationId)),
});
