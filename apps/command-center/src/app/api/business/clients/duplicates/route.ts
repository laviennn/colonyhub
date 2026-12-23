import { parseContact, z } from '@colonyhub/content/business';
import { findPossibleDuplicates } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';

/** Only reads, but as a POST: a name and a phone number do not belong in an address. */
export const POST = businessRoute({
  menu: 'clients',
  action: 'create',
  also: [{ menu: 'clients', action: 'view' }],
  readOnly: true,
  schema: z.object({ contact: z.string().max(254), name: z.string().max(160) }).strict(),
  handler: async ({ input }) => ({
    ok: true,
    value: await findPossibleDuplicates({ ...parseContact(input.contact), name: input.name }),
  }),
});
