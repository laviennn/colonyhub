import { z } from '@colonyhub/content/business';
import { listProjectNames } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';

/** The projects of one client: ids and names only, because it does not ask for `projects:view`. */
export const GET = businessRoute({
  menu: 'content-calendar',
  action: 'view',
  schema: z.object({ clientId: z.string().uuid() }).strict(),
  handler: async ({ input }) => ({ ok: true, value: await listProjectNames(input.clientId) }),
});
