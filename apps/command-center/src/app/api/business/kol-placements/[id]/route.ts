import { placementInputSchema } from '@colonyhub/content/business';
import { savePlacement } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

/** Also moves it along and stores its results. Paying is a route of its own. */
export const PATCH = businessRoute({
  menu: 'kol',
  action: 'edit',
  schema: changeBody(placementInputSchema),
  handler: async ({ params, input, actor }) =>
    savePlacement({ ...input.patch, id: params.id!, expectedRevision: input.expectedRevision }, actor, input.operationId),
});
