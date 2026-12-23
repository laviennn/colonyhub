import { expenseInputSchema } from '@colonyhub/content/business';
import { getExpense, saveExpense } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

export const GET = businessRoute({
  menu: 'finance',
  action: 'view',
  handler: async ({ params }) => {
    const expense = await getExpense(params.id!);
    return expense ? { ok: true, value: expense } : { ok: false, reason: 'not_found' };
  },
});

/** For what no report adds up. Another amount, date, fund, client or project needs `replace`. */
export const PATCH = businessRoute({
  menu: 'finance',
  action: 'edit',
  also: [{ menu: 'finance', action: 'view' }],
  schema: changeBody(expenseInputSchema),
  handler: async ({ params, input, actor }) =>
    saveExpense({ ...input.patch, id: params.id!, expectedRevision: input.expectedRevision }, actor, input.operationId),
});
