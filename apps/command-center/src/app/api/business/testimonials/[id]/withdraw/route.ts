import { operationIdSchema, withdrawSchema } from '@colonyhub/content/business';
import { withdrawTestimonial } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';
import { afterShowcaseChange } from '@/lib/public-showcase';

export const POST = businessRoute({
  menu: 'portfolio',
  action: 'delete',
  schema: withdrawSchema.extend({ operationId: operationIdSchema }).strict(),
  handler: async ({ params, input, actor }) => {
    const result = await withdrawTestimonial(params.id!, input.reason, actor, input.operationId);
    if (result.ok) await afterShowcaseChange();
    return result;
  },
});
