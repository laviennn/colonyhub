import { operationIdSchema, z } from '@colonyhub/content/business';
import { anonymizeClient, getPublicContentOfClient } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';
import { afterShowcaseChange } from '@/lib/public-showcase';
import { inactiveSchema, inactiveSince } from '@/lib/periods';

/** A request from the 12-month list sends `inactive` along, so it is refused when that is no longer true. */
export const POST = businessRoute({
  menu: 'clients',
  action: 'delete',
  schema: z.object({ operationId: operationIdSchema, inactive: inactiveSchema.optional() }).strict(),
  handler: async ({ params, input: { operationId, inactive }, actor }) => {
    const result = await anonymizeClient(params.id!, actor, operationId, { inactiveSince: inactive && inactiveSince(inactive) });
    if (result.ok) await afterShowcaseChange();
    return result;
  },
});

/** What will disappear along with the data, to read before confirming it. */
export const GET = businessRoute({
  menu: 'clients',
  action: 'delete',
  handler: async ({ params }) => ({ ok: true, value: await getPublicContentOfClient(params.id!) }),
});
