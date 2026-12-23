import type {
  Breakdown,
  ExpenseFund,
  InvoiceKind,
  InvoiceState,
  LineKind,
  PaymentMethod,
  RetainerStatus,
} from '@colonyhub/content/business';

export const INVOICE_STATE_LABELS: Record<InvoiceState, string> = {
  draft: 'Draft',
  belum_dibayar: 'Unpaid',
  sebagian: 'Partly paid',
  terlambat: 'Overdue',
  lunas: 'Paid',
  ditutup: 'Closed',
  batal: 'Cancelled',
};

export const INVOICE_KIND_LABELS: Record<InvoiceKind, string> = {
  dp: 'Down payment',
  termin: 'Installment',
  pelunasan: 'Final payment',
  retainer: 'Retainer',
  lainnya: 'Other',
};

export const LINE_KIND_LABELS: Record<LineKind, string> = { jasa: 'Service', titipan: 'Client funds (pass-through)' };

export const FUND_LABELS: Record<ExpenseFund, string> = {
  bisnis: 'colonyhub money',
  titipan: 'Client funds (pass-through)',
};

export const METHOD_LABELS: Record<PaymentMethod, string> = { transfer: 'Transfer', tunai: 'Cash', lainnya: 'Other' };

export const RETAINER_STATUS_LABELS: Record<RetainerStatus, string> = {
  menunggu: 'Waiting for activation',
  aktif: 'Active',
  jeda: 'Paused',
  selesai: 'Finished',
};

export const BREAKDOWN_LABELS: Record<Breakdown, string> = {
  unit: 'Unit',
  klien: 'Client',
  model: 'Model',
  asal: 'Source',
  kategori: 'Category',
};
