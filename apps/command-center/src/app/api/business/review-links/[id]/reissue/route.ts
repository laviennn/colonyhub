import { operationIdSchema, z, type ReviewKind } from '@colonyhub/content/business';
import { getReviewLinkKind, reissueReviewLink } from '@colonyhub/db';
import { businessRoute, type Access } from '@/lib/business-route';

/** Written out here, because route-coverage.test.ts reads the permissions from this file. */
const ACCESS = {
  proposal: { menu: 'proposals', action: 'publish' },
  deliverable: { menu: 'projects', action: 'publish' },
  content: { menu: 'content-calendar', action: 'publish' },
  report: { menu: 'reports', action: 'publish' },
  portfolio: { menu: 'portfolio', action: 'publish' },
  testimonial: { menu: 'portfolio', action: 'publish' },
} as const satisfies Record<ReviewKind, Access>;

/** `rawToken` is in the first answer only. */
export const POST = businessRoute({
  authorize: async ({ params }) => {
    const kind = await getReviewLinkKind(params.id!);
    return kind ? ACCESS[kind] : null;
  },
  schema: z.object({ operationId: operationIdSchema }).strict(),
  handler: async ({ params, input, actor }) => reissueReviewLink(params.id!, actor, input.operationId),
});
