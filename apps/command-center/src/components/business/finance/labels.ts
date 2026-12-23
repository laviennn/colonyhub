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
  belum_dibayar: 'Belum dibayar',
  sebagian: 'Dibayar sebagian',
  terlambat: 'Terlambat',
  lunas: 'Lunas',
  ditutup: 'Ditutup',
  batal: 'Dibatalkan',
};

export const INVOICE_KIND_LABELS: Record<InvoiceKind, string> = {
  dp: 'DP',
  termin: 'Termin',
  pelunasan: 'Pelunasan',
  retainer: 'Retainer',
  lainnya: 'Lainnya',
};

export const LINE_KIND_LABELS: Record<LineKind, string> = { jasa: 'Jasa', titipan: 'Budget klien (titipan)' };

export const FUND_LABELS: Record<ExpenseFund, string> = {
  bisnis: 'Uang colonyhub',
  titipan: 'Budget klien (titipan)',
};

export const METHOD_LABELS: Record<PaymentMethod, string> = { transfer: 'Transfer', tunai: 'Tunai', lainnya: 'Lainnya' };

export const RETAINER_STATUS_LABELS: Record<RetainerStatus, string> = {
  menunggu: 'Menunggu diaktifkan',
  aktif: 'Aktif',
  jeda: 'Dijeda',
  selesai: 'Selesai',
};

export const BREAKDOWN_LABELS: Record<Breakdown, string> = {
  unit: 'Unit',
  klien: 'Klien',
  model: 'Model',
  asal: 'Asal',
  kategori: 'Kategori',
};
