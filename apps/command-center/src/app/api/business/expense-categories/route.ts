import { listExpenseCategories } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';

export const GET = businessRoute({
  menu: 'finance',
  action: 'view',
  handler: async () => ({ ok: true, value: await listExpenseCategories() }),
});
