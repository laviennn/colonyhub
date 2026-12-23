import type {
  ExpenseCategoryRecord,
  ExpenseListItem,
  ExpenseRecord,
  InvoiceDetail,
  InvoiceListItem,
  RetainerListItem,
} from '@colonyhub/db';
import type { AsJson } from '../proposals/types';
import type { WithoutTimestamps } from '../shared';

/** What this user may do, decided on the server. The API checks it again. */
export type FinanceAccess = {
  create: boolean;
  edit: boolean;
  /** Issues invoices, records payments and starts retainers. */
  publish: boolean;
  /** Cancels, corrects amounts and writes off. */
  delete: boolean;
  /** Of the clients menu: links to clients and shows their leads. */
  seeClients: boolean;
};

export type InvoiceView = AsJson<InvoiceDetail>;
export type InvoiceItem = WithoutTimestamps<InvoiceListItem>;
export type PaymentView = InvoiceView['payments'][number];
export type ExpenseItem = WithoutTimestamps<ExpenseListItem>;
/** What the API answers: without the names of what it belongs to. */
export type SavedExpense = WithoutTimestamps<ExpenseRecord>;
export type RetainerItem = WithoutTimestamps<RetainerListItem>;
export type Category = ExpenseCategoryRecord;
export type Member = { id: string; name: string };
