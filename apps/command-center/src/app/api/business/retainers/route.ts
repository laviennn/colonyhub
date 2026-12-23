import { RETAINER_STATUSES, retainerInputSchema, z } from '@colonyhub/content/business';
import { listRetainers, saveRetainer } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';
import { PROPOSAL_MAX_BYTES } from '@/lib/upload-limits';

export const GET = businessRoute({
  menu: 'finance',
  action: 'view',
  schema: filterSchema({ status: z.enum(RETAINER_STATUSES), clientId: z.string().uuid() }).omit({ q: true }),
  handler: async ({ input }) => ({ ok: true, value: await listRetainers(input) }),
});

export const POST = businessRoute({
  menu: 'finance',
  action: 'create',
  also: [{ menu: 'finance', action: 'view' }],
  schema: createBody(retainerInputSchema),
  maxBytes: PROPOSAL_MAX_BYTES,
  handler: async ({ input, actor }) => created(await saveRetainer(input.input, actor, input.operationId)),
});
