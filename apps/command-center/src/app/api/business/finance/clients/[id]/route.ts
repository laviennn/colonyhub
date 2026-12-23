import { listClientWork } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';

/** The names of the projects of a client, and of its leads for people who may see clients. */
export const GET = businessRoute({
  menu: 'finance',
  action: 'view',
  handler: async ({ params, can }) => {
    const { projects, leads } = await listClientWork(params.id!);
    return { ok: true, value: { projects, leads: can('clients', 'view') ? leads : [] } };
  },
});
