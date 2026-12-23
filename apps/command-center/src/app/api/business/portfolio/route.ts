import { newWorkSchema, WORK_KINDS, z } from '@colonyhub/content/business';
import { createOwnWork, createPortfolioFromProject, listPortfolio } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

export const GET = businessRoute({
  menu: 'portfolio',
  action: 'view',
  schema: filterSchema({ status: z.enum(['draft', 'review', 'published', 'archived']), kind: z.enum(WORK_KINDS) }),
  handler: async ({ input }) => ({ ok: true, value: await listPortfolio(input) }),
});

/** Work for a client comes from its project; own work and concepts start with a title. */
export const POST = businessRoute({
  menu: 'portfolio',
  action: 'create',
  schema: createBody(newWorkSchema),
  handler: async ({ input: { input, operationId }, actor }) =>
    created(
      input.kind === 'client'
        ? await createPortfolioFromProject(input.clientProjectId, actor, operationId)
        : await createOwnWork(input, actor, operationId),
    ),
});
