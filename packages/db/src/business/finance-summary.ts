import { eq, sql, type SQL } from 'drizzle-orm';
import {
  compareAmounts,
  expenseCategoryLabel,
  FINANCE_UNIT_LABELS,
  percentOf,
  periodOf,
  periodRange,
  shiftPeriod,
  type Breakdown,
  type Compared,
  type IsoDate,
  type Period,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { exactNumber, openAmount, passthroughBalances, rupiah, type PassthroughBalance } from './finance-shared';
import { getBusinessDb, type BusinessTx } from './runtime';
import { invoices } from './schema';

/*
 * "Rumus uang" of the data contract, worked out by Postgres from the stored payments and expenses each
 * time. No total is stored, and no screen may add up amounts by itself.
 */

export type FinanceSummary = {
  period: Period;
  previous: Period;
  /** The end of the month, or today for the current one. */
  asOf: IsoDate;
  income: Compared;
  expense: Compared;
  net: Compared;
  outstanding: Compared & { invoices: number; overdue: number };
  /** Null when no client ever paid money to be passed on. `clients` leaves out a balance of 0. */
  passthrough: { balance: number; clients: PassthroughBalance[] } | null;
};
export type CashflowMonth = { period: Period; income: number; expense: number; net: number };
export type BreakdownRow = {
  /** A filter of `listInvoices` or `listExpenses`: a unit, client id, model, source or category. */
  key: string;
  label: string;
  amount: number;
  /** Percent of the whole, with one decimal. */
  share: number;
};

/** One moment for everything that is shown together. */
function readTogether<T>(read: (tx: BusinessTx) => Promise<T>): Promise<T> {
  return getBusinessDb().transaction(read, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

/** Cash on services from valid payments: every kind of income is a sum over these rows. */
const INCOME: SQL = sql`
  payment_allocations a
  join payments p on p.id = a.payment_id and p.status = 'sah'
  join invoice_lines l on l.id = a.invoice_line_id and l.kind = 'jasa'
  join invoices i on i.id = p.invoice_id`;
/** Valid expenses of colonyhub itself. */
const EXPENSE: SQL = sql`expenses e where e.status = 'sah' and e.fund = 'bisnis'`;

const inMonths = (column: SQL, from: Period, to: Period) =>
  sql`${column} between ${periodRange(from).start}::date and ${periodRange(to).end}::date`;

async function readCashflow(tx: Pick<BusinessTx, 'execute'>, endPeriod: Period, months: number): Promise<CashflowMonth[]> {
  const from = shiftPeriod(endPeriod, 1 - months);
  const { rows } = await tx.execute<{ period: string; income: string; expense: string }>(sql`
    select moved.period, sum(moved.income)::bigint as income, sum(moved.expense)::bigint as expense
    from (
      select to_char(p.received_on, 'YYYY-MM') as period, a.cash_amount as income, 0 as expense
      from ${INCOME} where ${inMonths(sql`p.received_on`, from, endPeriod)}
      union all
      select to_char(e.spent_on, 'YYYY-MM'), 0, e.amount
      from ${EXPENSE} and ${inMonths(sql`e.spent_on`, from, endPeriod)}
    ) moved
    group by moved.period`);
  const found = new Map(rows.map((row) => [row.period, row]));
  return Array.from({ length: months }, (_, index) => {
    const period = shiftPeriod(from, index);
    const row = found.get(period);
    const income = exactNumber(row?.income ?? 0);
    const expense = exactNumber(row?.expense ?? 0);
    return { period, income, expense, net: income - expense };
  });
}

async function readOutstanding(tx: BusinessTx, asOf: IsoDate) {
  const open = openAmount(asOf);
  const [row] = await tx
    .select({
      amount: rupiah(sql`coalesce(sum(${open}), 0)`),
      invoices: rupiah(sql`count(*) filter (where ${open} > 0)`),
      overdue: rupiah(sql`count(*) filter (where ${open} > 0 and ${invoices.dueOn} < ${asOf}::date)`),
    })
    .from(invoices)
    .where(eq(invoices.status, 'terbit'));
  return row!;
}

/** `today` decides how far the current month has come. */
export async function getFinanceSummary(period: Period, today: IsoDate): Promise<FinanceSummary> {
  const previous = shiftPeriod(period, -1);
  const { end } = periodRange(period);
  const asOf = period === periodOf(today) ? today : end;
  return readTogether(async (tx) => {
    const [before, now] = await readCashflow(tx, period, 2);
    const open = await readOutstanding(tx, asOf);
    const openBefore = await readOutstanding(tx, periodRange(previous).end);
    const hasPassthrough = (await passthroughBalances(tx)).length > 0;
    const balances = hasPassthrough ? await passthroughBalances(tx, { asOf }) : [];
    return {
      period,
      previous,
      asOf,
      income: compareAmounts(now!.income, before!.income),
      expense: compareAmounts(now!.expense, before!.expense),
      net: compareAmounts(now!.net, before!.net),
      outstanding: { ...compareAmounts(open.amount, openBefore.amount), invoices: open.invoices, overdue: open.overdue },
      passthrough: hasPassthrough
        ? {
            balance: balances.reduce((sum, { balance }) => sum + balance, 0),
            clients: balances.filter(({ balance }) => balance !== 0),
          }
        : null,
    };
  });
}

/** The months up to and including that one, the oldest first. A month without anything is 0. */
export async function getCashflowSeries(endPeriod: Period, months: number): Promise<CashflowMonth[]> {
  return readCashflow(getBusinessDb(), endPeriod, months);
}

const MODEL_LABELS: Record<string, string> = { seed: 'Seed', grow: 'Grow', scale: 'Scale', 'tanpa-model': 'No model' };
const SOURCE_NAMES: Record<string, string> = {
  instagram: 'Instagram',
  artikel: 'Article',
  iklan: 'Ads',
  referensi: 'Referral',
  pencarian: 'Search',
  lainnya: 'Other',
};

/** Income by unit, client, model or source, or expenses by category. The rows add up to that figure. */
export async function getBreakdown(period: Period, by: Breakdown): Promise<BreakdownRow[]> {
  const month = (column: SQL) => inMonths(column, period, period);
  const income = (key: SQL, label: SQL, joins: SQL = sql``) => sql`
    select ${key} as key, ${label} as label, sum(a.cash_amount)::bigint as amount
    from ${INCOME} ${joins} where ${month(sql`p.received_on`)} group by 1, 2`;
  const clientJoin = sql`join clients c on c.id = i.client_id left join leads d on d.id = i.lead_id`;
  const queries: Record<Breakdown, () => SQL> = {
    unit: () => income(sql`coalesce(l.unit, 'tanpa-unit')`, sql`coalesce(l.unit, 'tanpa-unit')`),
    klien: () => income(sql`c.id::text`, sql`c.name`, clientJoin),
    model: () => income(sql`coalesce(i.model, 'tanpa-model')`, sql`coalesce(i.model, 'tanpa-model')`),
    asal: () => income(sql`coalesce(d.source, c.first_source)`, sql`coalesce(d.source, c.first_source)`, clientJoin),
    kategori: () => sql`
      select g.key, g.label, sum(e.amount)::bigint as amount
      from expense_categories g join (select * from ${EXPENSE}) e on e.category_key = g.key
      where ${month(sql`e.spent_on`)} group by 1, 2`,
  };
  const labels: Partial<Record<Breakdown, Record<string, string>>> = { unit: FINANCE_UNIT_LABELS, model: MODEL_LABELS, asal: SOURCE_NAMES };
  const { rows: found } = await getBusinessDb().execute<{ key: string; label: string; amount: string }>(
    sql`select * from (${queries[by]()}) parts where amount > 0 order by amount desc, label, key`,
  );
  const labelOf = (row: { key: string; label: string }) =>
    by === 'kategori' ? expenseCategoryLabel(row) : (labels[by]?.[row.key] ?? row.label);
  const rows = found.map((row) => ({ key: row.key, label: labelOf(row), amount: exactNumber(row.amount) }));
  const whole = rows.reduce((sum, { amount }) => sum + amount, 0);
  return rows.map((row) => ({ ...row, share: percentOf(row.amount, whole) }));
}

/** "Laba proyek", over all months. */
export async function getProjectProfit(projectId: string): Promise<{ income: number; expense: number; profit: number }> {
  if (!isUuid(projectId)) return { income: 0, expense: 0, profit: 0 };
  const {
    rows: [row],
  } = await getBusinessDb().execute<{ income: string; expense: string }>(sql`
    select
      (select coalesce(sum(a.cash_amount), 0)::bigint from ${INCOME} where i.project_id = ${projectId}) as income,
      (select coalesce(sum(e.amount), 0)::bigint from ${EXPENSE} and e.project_id = ${projectId}) as expense`);
  const income = exactNumber(row!.income);
  const expense = exactNumber(row!.expense);
  return { income, expense, profit: income - expense };
}
