import { KOL_PLATFORMS, KOL_STATUSES, kolInputSchema, z } from '@colonyhub/content/business';
import { listKols, saveKol } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

export const GET = businessRoute({
  menu: 'kol',
  action: 'view',
  schema: filterSchema({ platform: z.enum(KOL_PLATFORMS), niche: z.string().max(40), status: z.enum(KOL_STATUSES) }),
  handler: async ({ input }) => ({ ok: true, value: await listKols(input) }),
});

/** The answer has the contacts, so it asks for `kol:view` too. */
export const POST = businessRoute({
  menu: 'kol',
  action: 'create',
  also: [{ menu: 'kol', action: 'view' }],
  schema: createBody(kolInputSchema),
  handler: async ({ input, actor }) => created(await saveKol(input.input, actor, input.operationId)),
});
