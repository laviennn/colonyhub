import { isoDateSchema, z } from '@colonyhub/content/business';
import { getClient, revokeAccessRecord } from '@colonyhub/db';
import { businessRoute, createBody } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'clients',
  action: 'edit',
  schema: createBody(z.object({ revokedOn: isoDateSchema }).strict()),
  handler: async ({ params, input, actor }) => {
    const recordId = params.recordId!.toLowerCase();
    const detail = await getClient(params.id!);
    if (!detail?.accessRecords.some((record) => record.id === recordId)) return { ok: false, reason: 'not_found' };
    return revokeAccessRecord(recordId, input.input.revokedOn, actor, input.operationId);
  },
});
