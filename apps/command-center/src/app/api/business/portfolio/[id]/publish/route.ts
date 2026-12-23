import { publishPortfolio } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';
import { afterShowcaseChange } from '@/lib/public-showcase';

export const POST = businessRoute({
  menu: 'portfolio',
  action: 'publish',
  schema: revisionBody,
  handler: async ({ params, input, actor }) => {
    const result = await publishPortfolio(params.id!, input.expectedRevision, actor, input.operationId);
    if (result.ok) await afterShowcaseChange();
    return result;
  },
});
