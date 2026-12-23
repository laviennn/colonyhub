import { getTestimonial } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';

/** Only to read: what a client said is never changed here. */
export const GET = businessRoute({
  menu: 'portfolio',
  action: 'view',
  handler: async ({ params }) => {
    const detail = await getTestimonial(params.id!);
    return detail ? { ok: true, value: detail } : { ok: false, reason: 'not_found' };
  },
});
