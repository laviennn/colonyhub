import { testimonialRequestSchema } from '@colonyhub/content/business';
import { requestTestimonial } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

/** `rawToken` is in the first answer only. */
export const POST = businessRoute({
  menu: 'portfolio',
  action: 'publish',
  schema: createBody(testimonialRequestSchema),
  handler: async ({ input: { input, operationId }, actor }) => created(await requestTestimonial(input, actor, operationId)),
});
