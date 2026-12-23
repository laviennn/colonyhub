import { operationIdSchema, z, type ReviewKind } from '@colonyhub/content/business';
import { getReviewLinkKind, revokeReviewLink } from '@colonyhub/db';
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

export const POST = businessRoute({
  authorize: async ({ params }) => {
    const kind = await getReviewLinkKind(params.id!);
    return kind ? ACCESS[kind] : null;
  },
  // The screens send an operation id with every change. This one can be repeated without it.
  // `confirmDecided` says that the person knows the client has answered through this link.
  schema: z.object({ operationId: operationIdSchema, confirmDecided: z.literal(true).optional() }).strict(),
  handler: async ({ params, input, actor }) =>
    revokeReviewLink(params.id!, 'manual', actor, { confirmDecided: input.confirmDecided }),
});
