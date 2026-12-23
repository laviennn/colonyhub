import { proposalInputSchema } from '@colonyhub/content/business';
import { getProposal, saveProposal } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';
import { PROPOSAL_MAX_BYTES } from '@/lib/upload-limits';

export const GET = businessRoute({
  menu: 'proposals',
  action: 'view',
  openAmounts: true,
  handler: async ({ params }) => {
    const detail = await getProposal(params.id!);
    return detail ? { ok: true, value: detail } : { ok: false, reason: 'not_found' };
  },
});

/** Replaces the whole content. A proposal that was sent becomes a draft again and its link closes. */
export const PATCH = businessRoute({
  menu: 'proposals',
  action: 'edit',
  openAmounts: true,
  schema: changeBody(proposalInputSchema),
  maxBytes: PROPOSAL_MAX_BYTES,
  handler: async ({ params, input, actor }) =>
    saveProposal({ ...input.patch, id: params.id!, expectedRevision: input.expectedRevision }, actor, input.operationId),
});
