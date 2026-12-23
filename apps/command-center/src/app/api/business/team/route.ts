import { teamMemberInputSchema, todayJakarta } from '@colonyhub/content/business';
import { saveTeamMember, teamLoad } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

export const GET = businessRoute({
  menu: 'team',
  action: 'view',
  handler: async () => ({ ok: true, value: await teamLoad(todayJakarta()) }),
});

export const POST = businessRoute({
  menu: 'team',
  action: 'create',
  schema: createBody(teamMemberInputSchema),
  handler: async ({ input, actor }) => created(await saveTeamMember(input.input, actor, input.operationId)),
});
