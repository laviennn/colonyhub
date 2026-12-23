import { testimonialPublishSchema } from '@colonyhub/content/business';
import { publishTestimonial } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';
import { afterShowcaseChange } from '@/lib/public-showcase';

/** PATCH, because publishing again only changes the translation. */
export const PATCH = businessRoute({
  menu: 'portfolio',
  action: 'publish',
  schema: changeBody(testimonialPublishSchema),
  handler: async ({ params, input: { patch, expectedRevision, operationId }, actor }) => {
    const result = await publishTestimonial(params.id!, patch, expectedRevision, actor, operationId);
    if (result.ok) await afterShowcaseChange();
    return result;
  },
});
