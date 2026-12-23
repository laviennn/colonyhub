import { invoiceDraftSchema } from '@colonyhub/content/business';
import { getInvoice, saveInvoiceDraft } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';
import { PROPOSAL_MAX_BYTES } from '@/lib/upload-limits';

export const GET = businessRoute({
  menu: 'finance',
  action: 'view',
  handler: async ({ params }) => {
    const detail = await getInvoice(params.id!);
    return detail ? { ok: true, value: detail } : { ok: false, reason: 'not_found' };
  },
});

/** Only a draft can change. `lines` is always the whole list. */
export const PATCH = businessRoute({
  menu: 'finance',
  action: 'edit',
  also: [{ menu: 'finance', action: 'view' }],
  schema: changeBody(invoiceDraftSchema),
  maxBytes: PROPOSAL_MAX_BYTES,
  handler: async ({ params, input, actor }) =>
    saveInvoiceDraft({ ...input.patch, id: params.id!, expectedRevision: input.expectedRevision }, actor, input.operationId),
});
