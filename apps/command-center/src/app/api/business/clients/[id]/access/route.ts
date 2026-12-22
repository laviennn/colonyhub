import { accessRecordInputSchema } from '@colonyhub/content/business';
import { saveAccessRecord } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'clients',
  action: 'create',
  // The client is the one in the address.
  schema: createBody(accessRecordInputSchema.omit({ clientId: true })),
  handler: async ({ params, input, actor }) =>
    created(await saveAccessRecord({ ...input.input, clientId: params.id! }, actor, input.operationId)),
});
