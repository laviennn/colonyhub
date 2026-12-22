import { contactInputSchema } from '@colonyhub/content/business';
import { saveContact } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'clients',
  action: 'create',
  schema: createBody(contactInputSchema),
  handler: async ({ params, input, actor }) =>
    created(await saveContact({ ...input.input, clientId: params.id! }, actor, input.operationId)),
});
