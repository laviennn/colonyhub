import { EXPENSE_FUNDS, expenseInputSchema, MONEY_STATUSES, periodSchema, z } from '@colonyhub/content/business';
import { listExpenses, saveExpense } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';

/** Only the valid ones, unless `status` says otherwise. */
export const GET = businessRoute({
  menu: 'finance',
  action: 'view',
  schema: filterSchema({
    period: periodSchema,
    categoryKey: z.string().max(40),
    projectId: z.string().uuid(),
    clientId: z.string().uuid(),
    fund: z.enum(EXPENSE_FUNDS),
    status: z.enum(MONEY_STATUSES),
  }).omit({ q: true }),
  handler: async ({ input }) => ({ ok: true, value: await listExpenses(input) }),
});

export const POST = businessRoute({
  menu: 'finance',
  action: 'create',
  also: [{ menu: 'finance', action: 'view' }],
  schema: createBody(expenseInputSchema),
  handler: async ({ input, actor }) => created(await saveExpense(input.input, actor, input.operationId)),
});
