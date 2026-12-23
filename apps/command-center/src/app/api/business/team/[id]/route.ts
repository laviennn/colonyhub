import { teamMemberInputSchema, todayJakarta } from '@colonyhub/content/business';
import { listMemberWork, saveTeamMember, teamLoad } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

/** `work` names projects and clients, so it is null for someone without `projects:view`. */
export const GET = businessRoute({
  menu: 'team',
  action: 'view',
  handler: async ({ params, can }) => {
    const [found] = (await teamLoad(todayJakarta(), { memberId: params.id! })).items;
    if (!found) return { ok: false, reason: 'not_found' };
    return { ok: true, value: { ...found, work: can('projects', 'view') ? await listMemberWork(params.id!) : null } };
  },
});

export const PATCH = businessRoute({
  menu: 'team',
  action: 'edit',
  schema: changeBody(teamMemberInputSchema),
  handler: async ({ params, input, actor }) =>
    saveTeamMember({ ...input.patch, id: params.id!, expectedRevision: input.expectedRevision }, actor, input.operationId),
});
