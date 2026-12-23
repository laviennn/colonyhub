import { writeOffSchema } from '@colonyhub/content/business';
import { writeOffInvoice } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

/** With `writeOff: null` the invoice is open again. */
export const POST = businessRoute({
  menu: 'finance',
  action: 'delete',
  also: [{ menu: 'finance', action: 'view' }],
  schema: revisionBody.extend({ writeOff: writeOffSchema.nullable() }),
  handler: async ({ params, input, actor }) =>
    writeOffInvoice(params.id!, input.writeOff, input.expectedRevision, actor, input.operationId),
});
