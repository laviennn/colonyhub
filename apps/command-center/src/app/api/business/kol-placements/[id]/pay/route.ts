import { placementPaymentSchema } from '@colonyhub/content/business';
import { payPlacement } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

/** Records an expense, so it asks for what every new expense asks for as well. */
export const POST = businessRoute({
  menu: 'kol',
  action: 'edit',
  also: [
    { menu: 'finance', action: 'create' },
    { menu: 'finance', action: 'view' },
  ],
  schema: revisionBody.extend(placementPaymentSchema.shape),
  handler: async ({ params, input: { operationId, expectedRevision, ...input }, actor }) =>
    payPlacement(params.id!, input, expectedRevision, actor, operationId),
});
