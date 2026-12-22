import { contactInputSchema } from '@colonyhub/content/business';
import { saveContact } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const PATCH = businessRoute({
  menu: 'clients',
  action: 'edit',
  schema: changeBody(contactInputSchema),
  handler: async ({ params, input: { patch, expectedRevision, operationId }, actor }) =>
    saveContact({ ...patch, id: params.contactId!, clientId: params.id!, expectedRevision }, actor, operationId),
});
