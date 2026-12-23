import { TESTIMONIAL_STATUSES, z } from '@colonyhub/content/business';
import { listTestimonials } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

export const GET = businessRoute({
  menu: 'portfolio',
  action: 'view',
  schema: filterSchema({ status: z.enum(TESTIMONIAL_STATUSES) }),
  handler: async ({ input }) => ({ ok: true, value: await listTestimonials(input) }),
});
