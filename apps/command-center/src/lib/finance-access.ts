import type { FinanceAccess } from '@/components/business/finance/types';
import type { BusinessPageContext } from './business-page';

/** What the Finance screens may offer this user. */
export const financeAccess = (can: BusinessPageContext['can']): FinanceAccess => ({
  create: can('finance', 'create'),
  edit: can('finance', 'edit'),
  publish: can('finance', 'publish'),
  delete: can('finance', 'delete'),
  seeClients: can('clients', 'view'),
});
