import type { KolAccess } from '@/components/business/kol/types';
import type { BusinessPageContext } from './business-page';

export const kolAccess = (can: BusinessPageContext['can']): KolAccess => ({
  create: can('kol', 'create'),
  edit: can('kol', 'edit'),
  delete: can('kol', 'delete'),
  money: can('finance', 'view'),
  pay: can('kol', 'edit') && can('finance', 'create') && can('finance', 'view'),
});
