import type { Metadata } from 'next';
import Link from 'next/link';
import { periodOf, todayJakarta } from '@colonyhub/content/business';
import {
  getBreakdown,
  getCashflowSeries,
  getFinanceSummary,
  listAssignees,
  listExpenseCategories,
  listExpenses,
  listInvoices,
  listRetainers,
} from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { BreakdownTable } from '@/components/business/finance/BreakdownTable';
import { CashflowChart } from '@/components/business/finance/CashflowChart';
import { ExpenseList } from '@/components/business/finance/ExpenseList';
import { InvoiceList } from '@/components/business/finance/InvoiceList';
import { KpiCards } from '@/components/business/finance/KpiCards';
import {
  FINANCE_LISTS,
  listHref,
  readFinanceParams,
  type FinanceList,
  type FinanceParams,
  type SearchParams,
} from '@/components/business/finance/params';
import { PassthroughCard } from '@/components/business/finance/PassthroughCard';
import { PeriodPicker } from '@/components/business/finance/PeriodPicker';
import { RetainerList } from '@/components/business/finance/RetainerList';
import type { FinanceAccess } from '@/components/business/finance/types';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';
import { financeAccess } from '@/lib/finance-access';

export const metadata: Metadata = { title: 'Finance | colonyhub' };

const CHART_MONTHS = 12;

type Props = { searchParams: Promise<SearchParams> };
type ListProps = { params: FinanceParams; access: FinanceAccess; today: string; asOf: string };

export default businessPage<Props>({ menu: 'finance', action: 'view' }, async ({ searchParams }, { user, can }) => {
  const today = todayJakarta();
  const params = readFinanceParams(await searchParams, periodOf(today));
  const { bulan, rincian, daftar } = params;
  const access = financeAccess(can);
  const [summary, series, rows] = await Promise.all([
    getFinanceSummary(bulan, today),
    getCashflowSeries(bulan, CHART_MONTHS),
    getBreakdown(bulan, rincian),
  ]);
  const List = LISTS[daftar];
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <div className="cc-page-head">
          <h1>Finance</h1>
          <PeriodPicker params={params} thisMonth={periodOf(today)} />
        </div>
        <KpiCards summary={summary} params={params} />
        {summary.passthrough ? <PassthroughCard passthrough={summary.passthrough} params={params} /> : null}
        <div className="cc-fin-pair">
          <CashflowChart series={series} />
          <BreakdownTable
            rows={rows}
            total={rincian === 'kategori' ? summary.expense.current : summary.income.current}
            params={params}
          />
        </div>
        <section id="daftar" className="cc-stack" aria-label={FINANCE_LISTS[daftar]}>
          <div className="cc-toolbar">
            <nav aria-label="Daftar Finance" className="cc-filters">
              {(Object.keys(FINANCE_LISTS) as FinanceList[]).map((name) => (
                <Link
                  key={name}
                  href={listHref(params, name)}
                  scroll={false}
                  className="cc-pill"
                  aria-current={name === daftar ? 'page' : undefined}
                >
                  {FINANCE_LISTS[name]}
                </Link>
              ))}
            </nav>
            {daftar === 'invoice' && access.create ? (
              <Link href="/finance/invoices/new" className="cc-btn cc-btn--navy">
                + Buat invoice
              </Link>
            ) : null}
          </div>
          <List params={params} access={access} today={today} asOf={summary.asOf} />
        </section>
      </BusinessScreen>
    </AppShell>
  );
});

async function Invoices({ params, today, asOf }: ListProps) {
  const { dari, bulan, unit, model, asal: source, klien: clientId, proyek: projectId, status: state } = params;
  const behind = dari === 'pemasukan' ? { paidIn: bulan } : dari === 'belum-dibayar' ? { openAt: asOf } : { state };
  const list = await listInvoices({ ...behind, unit, model, source, clientId, projectId }, { today });
  return <InvoiceList key={JSON.stringify(params)} list={list} params={params} today={today} />;
}

async function Expenses({ params, access, today }: ListProps) {
  const { bulan, waktu, kategori: categoryKey, dana: fund, klien: clientId, proyek: projectId } = params;
  const status = params.status === 'batal' ? 'batal' : 'sah';
  const [list, categories, team] = await Promise.all([
    listExpenses({ period: waktu ? undefined : bulan, categoryKey, fund, clientId, projectId, status }),
    listExpenseCategories(),
    listAssignees(today),
  ]);
  const members = team.items.filter((member) => member.status === 'aktif').map(({ id, name }) => ({ id, name }));
  return <ExpenseList list={list} params={params} categories={categories} members={members} access={access} />;
}

async function Retainers({ access }: ListProps) {
  return <RetainerList list={await listRetainers()} access={access} />;
}

const LISTS: Record<FinanceList, (props: ListProps) => Promise<React.ReactElement>> = {
  invoice: Invoices,
  pengeluaran: Expenses,
  retainer: Retainers,
};
