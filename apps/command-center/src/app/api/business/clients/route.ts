import { CLIENT_STAGES, clientInputSchema, shiftDate, todayJakarta, z } from '@colonyhub/content/business';
import { listClients, saveClient } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

export const GET = businessRoute({
  menu: 'clients',
  action: 'view',
  // `inactive` only takes 12, the number of months the privacy policy promises.
  schema: filterSchema({ stage: z.enum(CLIENT_STAGES), inactive: z.literal('12') }),
  handler: async ({ input: { inactive, ...filter } }) => {
    const inactiveSince = inactive && shiftDate(todayJakarta(), { months: -12 });
    return { ok: true, value: await listClients({ ...filter, inactiveSince }) };
  },
});

export const POST = businessRoute({
  menu: 'clients',
  action: 'create',
  schema: createBody(clientInputSchema),
  handler: async ({ input, actor }) => created(await saveClient(input.input, actor, input.operationId)),
});
