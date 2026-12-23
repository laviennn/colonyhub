import { issueInputSchema } from '@colonyhub/content/business';
import { issueInvoice } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'finance',
  action: 'publish',
  also: [{ menu: 'finance', action: 'view' }],
  schema: changeBody(issueInputSchema),
  handler: async ({ params, input, actor }) =>
    issueInvoice(params.id!, input.patch, input.expectedRevision, actor, input.operationId),
});
