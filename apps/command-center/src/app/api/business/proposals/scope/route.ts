import { buildProposalDraft, UNIT_SLUGS, z } from '@colonyhub/content/business';
import { businessRoute } from '@/lib/business-route';

/** An address such as `?units=creative,growth&locale=id`. */
const query = z
  .object({
    units: z
      .string()
      .default('')
      .transform((text) => text.split(',').filter(Boolean))
      .pipe(z.array(z.enum(UNIT_SLUGS))),
    locale: z.enum(['en', 'id']),
  })
  .strict();

/**
 * What the site publishes as the work of these units. Built here and not in the browser, which would
 * have to download the texts of every service page. The rows get their ids where they are put to use.
 */
export const GET = businessRoute({
  menu: 'proposals',
  action: 'view',
  schema: query,
  handler: async ({ input }) => {
    const { scope, exclusions } = buildProposalDraft({ ...input, title: '', model: 'seed' });
    return {
      ok: true,
      value: { scope: scope.map(({ unit, text }) => ({ unit, text })), exclusions: exclusions.map(({ text }) => text) },
    };
  },
});
