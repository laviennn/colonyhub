import { retainerInputSchema } from '@colonyhub/content/business';
import { getRetainer, saveRetainer } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';
import { PROPOSAL_MAX_BYTES } from '@/lib/upload-limits';

export const GET = businessRoute({
  menu: 'finance',
  action: 'view',
  handler: async ({ params }) => {
    const retainer = await getRetainer(params.id!);
    return retainer ? { ok: true, value: retainer } : { ok: false, reason: 'not_found' };
  },
});

export const PATCH = businessRoute({
  menu: 'finance',
  action: 'edit',
  also: [{ menu: 'finance', action: 'view' }],
  schema: changeBody(retainerInputSchema),
  maxBytes: PROPOSAL_MAX_BYTES,
  handler: async ({ params, input, actor }) =>
    saveRetainer({ ...input.patch, id: params.id!, expectedRevision: input.expectedRevision }, actor, input.operationId),
});
