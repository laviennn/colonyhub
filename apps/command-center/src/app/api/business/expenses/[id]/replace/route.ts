import { expenseInputSchema, reasonSchema } from '@colonyhub/content/business';
import { replaceExpense } from '@colonyhub/db';
import { businessRoute, changeBody, created } from '@/lib/business-route';

/** Cancels this expense and gives the corrected one. */
export const POST = businessRoute({
  menu: 'finance',
  action: 'delete',
  also: [
    { menu: 'finance', action: 'view' },
    { menu: 'finance', action: 'create' },
  ],
  schema: changeBody(expenseInputSchema.extend({ reason: reasonSchema })),
  handler: async ({ params, input, actor }) =>
    created(await replaceExpense(params.id!, input.patch, input.expectedRevision, actor, input.operationId)),
});
