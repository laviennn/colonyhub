import { paymentInputSchema } from '@colonyhub/content/business';
import { recordPayment } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';

export const POST = businessRoute({
  menu: 'finance',
  action: 'publish',
  also: [{ menu: 'finance', action: 'view' }],
  schema: createBody(paymentInputSchema),
  handler: async ({ params, input, actor }) =>
    created(await recordPayment({ ...input.input, invoiceId: params.id! }, actor, input.operationId)),
});
