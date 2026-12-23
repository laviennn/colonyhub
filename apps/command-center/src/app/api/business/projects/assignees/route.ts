import { todayJakarta } from '@colonyhub/content/business';
import { listAssignees } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';

/** Who can lead a project or do its work, with how much they have. No contacts: those need `team:view`. */
export const GET = businessRoute({
  menu: 'projects',
  action: 'view',
  handler: async () => ({ ok: true, value: await listAssignees(todayJakarta()) }),
});
