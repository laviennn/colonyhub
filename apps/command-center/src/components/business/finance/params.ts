import {
  BREAKDOWNS,
  EXPENSE_FUNDS,
  INVOICE_STATES,
  LEAD_SOURCES,
  periodSchema,
  UNIT_SLUGS,
  type Breakdown,
  type ExpenseFund,
  type InvoiceState,
  type LeadSource,
  type Model,
  type Period,
  type UnitSlug,
} from '@colonyhub/content/business';

/* The address of the Finance page holds everything that is chosen on it, so a figure can be linked to. */

export const FINANCE_LISTS = { invoice: 'Invoice', pengeluaran: 'Pengeluaran', retainer: 'Retainer' } as const;
export type FinanceList = keyof typeof FINANCE_LISTS;

/** `dari` opens the invoices behind a figure of the month. */
type ListFilters = {
  dari?: 'pemasukan' | 'belum-dibayar';
  status?: InvoiceState;
  unit?: UnitSlug;
  model?: Model | 'tanpa-model';
  asal?: LeadSource;
  klien?: string;
  proyek?: string;
  kategori?: string;
  dana?: ExpenseFund;
  /** Expenses are those of the month, unless this says otherwise. */
  waktu?: 'semua';
};
export type FinanceParams = { bulan: Period; rincian: Breakdown; daftar: FinanceList } & ListFilters;

export type SearchParams = Record<string, string | string[] | undefined>;

const FILTERS = ['dari', 'status', 'unit', 'model', 'asal', 'klien', 'proyek', 'kategori', 'dana', 'waktu'] as const;

/** Whatever is unknown is left out. A month that has not begun becomes this month. */
export function readFinanceParams(search: SearchParams, thisMonth: Period): FinanceParams {
  const oneOf = <T extends string>(name: string, allowed: readonly T[]) => allowed.find((value) => value === search[name]);
  const matching = (name: string, pattern: RegExp) => {
    const value = search[name];
    return typeof value === 'string' && pattern.test(value) ? value : undefined;
  };
  const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const month = periodSchema.safeParse(search.bulan);
  return {
    bulan: month.success && month.data <= thisMonth ? month.data : thisMonth,
    rincian: oneOf('rincian', BREAKDOWNS) ?? 'unit',
    daftar: oneOf('daftar', Object.keys(FINANCE_LISTS) as FinanceList[]) ?? 'invoice',
    dari: oneOf('dari', ['pemasukan', 'belum-dibayar']),
    status: oneOf('status', INVOICE_STATES),
    unit: oneOf('unit', UNIT_SLUGS),
    model: oneOf('model', ['seed', 'grow', 'scale', 'tanpa-model']),
    asal: oneOf('asal', LEAD_SOURCES),
    klien: matching('klien', uuid),
    proyek: matching('proyek', uuid),
    kategori: matching('kategori', /^[a-z][a-z-]{0,39}$/),
    dana: oneOf('dana', EXPENSE_FUNDS),
    waktu: oneOf('waktu', ['semua']),
  };
}

export function financeHref(params: Partial<FinanceParams>): string {
  const query = new URLSearchParams();
  for (const name of ['bulan', 'rincian', 'daftar', ...FILTERS] as const) {
    const value = params[name];
    if (value) query.set(name, value);
  }
  const text = query.toString();
  return text ? `/finance?${text}` : '/finance';
}

/** Another list of the same month, with these filters and no others. */
export const listHref = (params: FinanceParams, daftar: FinanceList, filters: ListFilters = {}): string =>
  `${financeHref({ bulan: params.bulan, rincian: params.rincian, daftar, ...filters })}#daftar`;

/** The invoices or expenses behind one row of the breakdown. */
export function breakdownHref(params: FinanceParams, key: string): string {
  const { rincian } = params;
  if (rincian === 'kategori') return listHref(params, 'pengeluaran', { dana: 'bisnis', kategori: key });
  return listHref(params, 'invoice', { dari: 'pemasukan', [rincian]: key });
}
