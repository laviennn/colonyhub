import { archiveKol } from '@colonyhub/db';
import { businessRoute, revisionBody } from '@/lib/business-route';

/** The answer has the contacts, so it asks for `kol:view` too. */
export const POST = businessRoute({
  menu: 'kol',
  action: 'delete',
  also: [{ menu: 'kol', action: 'view' }],
  schema: revisionBody,
  handler: async ({ params, input, actor }) => archiveKol(params.id!, input.expectedRevision, actor, input.operationId),
});
