import { deleteReport } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

/** Only a draft, so nothing that a client can still open. */
export const POST = businessRoute({
  menu: 'reports',
  action: 'delete',
  schema: revisionBody,
  handler: async ({ params, input, actor }) => deleteReport(params.id!, input.expectedRevision, actor, input.operationId),
});
