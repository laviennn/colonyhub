import { kolInputSchema } from '@colonyhub/content/business';
import { getKol, saveKol } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const GET = businessRoute({
  menu: 'kol',
  action: 'view',
  handler: async ({ params }) => {
    const detail = await getKol(params.id!);
    return detail ? { ok: true, value: detail } : { ok: false, reason: 'not_found' };
  },
});

/** The answer has the contacts, so it asks for `kol:view` too. */
export const PATCH = businessRoute({
  menu: 'kol',
  action: 'edit',
  also: [{ menu: 'kol', action: 'view' }],
  schema: changeBody(kolInputSchema),
  handler: async ({ params, input, actor }) =>
    saveKol({ ...input.patch, id: params.id!, expectedRevision: input.expectedRevision }, actor, input.operationId),
});
