import { todayJakarta } from '@colonyhub/content/business';
import { listAssignees } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';

/** Who can make the content. No contacts: those need `team:view`. */
export const GET = businessRoute({
  menu: 'content-calendar',
  action: 'view',
  handler: async () => ({ ok: true, value: await listAssignees(todayJakarta()) }),
});
