import { PROPOSAL_STATUSES, proposalInputSchema, z } from '@colonyhub/content/business';
import { listProposals, saveProposal } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';
import { PROPOSAL_MAX_BYTES } from '@/lib/upload-limits';

export const GET = businessRoute({
  menu: 'proposals',
  action: 'view',
  openAmounts: true,
  schema: filterSchema({ status: z.enum(PROPOSAL_STATUSES), clientId: z.string().uuid() }),
  handler: async ({ input }) => ({ ok: true, value: await listProposals(input) }),
});

export const POST = businessRoute({
  menu: 'proposals',
  action: 'create',
  openAmounts: true,
  schema: createBody(proposalInputSchema),
  maxBytes: PROPOSAL_MAX_BYTES,
  handler: async ({ input, actor }) => created(await saveProposal(input.input, actor, input.operationId)),
});
