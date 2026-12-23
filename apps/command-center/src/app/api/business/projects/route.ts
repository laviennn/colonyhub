import { CLOSED_PROJECT_STATUSES, OPEN_PROJECT_STATUSES, projectInputSchema, UNIT_SLUGS, z } from '@colonyhub/content/business';
import { createProject, listProjectBoard } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

/** `berakhir` is the filter "Selesai" of the board: finished and cancelled projects. */
const SHOWN = { terbuka: OPEN_PROJECT_STATUSES, berakhir: CLOSED_PROJECT_STATUSES } as const;

export const GET = businessRoute({
  menu: 'projects',
  action: 'view',
  schema: filterSchema({
    unit: z.enum(UNIT_SLUGS),
    leadMemberId: z.string().uuid(),
    show: z.enum(['terbuka', 'berakhir']),
  }),
  handler: async ({ input: { show = 'terbuka', ...filter } }) => ({
    ok: true,
    value: await listProjectBoard({ ...filter, status: SHOWN[show] }),
  }),
});

export const POST = businessRoute({
  menu: 'projects',
  action: 'create',
  schema: createBody(projectInputSchema),
  handler: async ({ input, actor }) => created(await createProject(input.input, actor, input.operationId)),
});
