import { KOL_PLATFORMS, normalizeHandle, z } from '@colonyhub/content/business';
import { findKolDuplicates } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';

/** Only reads, but as a POST: the account of a person does not belong in an address. */
export const POST = businessRoute({
  menu: 'kol',
  action: 'view',
  readOnly: true,
  schema: z
    .object({
      accounts: z.array(z.object({ platform: z.enum(KOL_PLATFORMS), handle: z.string().max(500) }).strict()).max(20),
      /** The creator that is being edited. */
      exceptId: z.string().uuid().optional(),
    })
    .strict(),
  handler: async ({ input: { accounts, exceptId } }) => ({
    ok: true,
    value: await findKolDuplicates(
      accounts.map(({ platform, handle }) => ({ platform, handle: normalizeHandle(platform, handle) })),
      { exceptId },
    ),
  }),
});
