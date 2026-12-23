import { afterEach, describe, expect, it, vi } from 'vitest';
import { shiftPeriod, todayJakarta, type Breakdown, type Period } from '@colonyhub/content/business';
import {
  getBreakdown,
  getCashflowSeries,
  getFinanceSummary,
  getInvoice,
  getProjectProfit,
  createProject,
  listExpenses,
  listInvoices,
  saveInvoiceDraft,
  writeOffInvoice,
} from '../../index';
import { databaseUrl, done, op, useClientDatabase } from './client-fixtures';
import { line, setToday, useFinanceDatabase } from './finance-fixture-f1';

const TODAY = '2027-03-05';
const JAN = '2027-01';
const FEB = '2027-02';

describe.skipIf(!databaseUrl)('finance summary', () => {
  const { state, addF1, addClient, saveProfile, draft, issue, pay, spend } = useFinanceDatabase(useClientDatabase());
  afterEach(() => {
    vi.useRealTimers();
  });
  const amounts = async (period: Period, by: Breakdown) =>
    Object.fromEntries((await getBreakdown(period, by)).map(({ key, amount }) => [key, amount]));
  const total = (parts: Record<string, number>) => Object.values(parts).reduce((sum, amount) => sum + amount, 0);
  const counted = async (filter: Parameters<typeof listInvoices>[0]) =>
    (await listInvoices(filter)).items.reduce((sum, item) => sum + item.counted!, 0);

  it('gives exactly the table of F1', async () => {
    const { second } = await addF1();
    expect(await getFinanceSummary(FEB, TODAY)).toEqual({
      period: FEB,
      previous: JAN,
      asOf: '2027-02-28',
      income: { current: 12_300_000, previous: 10_000_000, deltaAmount: 2_300_000, deltaPercent: 23 },
      expense: { current: 500_000, previous: 2_000_000, deltaAmount: -1_500_000, deltaPercent: -75 },
      net: { current: 11_800_000, previous: 8_000_000, deltaAmount: 3_800_000, deltaPercent: 47.5 },
      outstanding: {
        current: 4_000_000,
        previous: 8_000_000,
        deltaAmount: -4_000_000,
        deltaPercent: -50,
        invoices: 1,
        overdue: 1,
      },
      passthrough: { balance: 500_000, clients: [{ clientId: second.clientId, clientName: 'PT Contoh Dua', balance: 500_000 }] },
    });
    const january = await getFinanceSummary(JAN, TODAY);
    expect(january.outstanding).toMatchObject({ current: 8_000_000, invoices: 1, overdue: 0 });
    expect(january.passthrough).toEqual({ balance: 0, clients: [] });

    expect(await getBreakdown(FEB, 'unit')).toEqual([
      { key: 'strategy', label: 'Strategy', amount: 9_800_000, share: 79.7 },
      { key: 'growth', label: 'Growth', amount: 2_500_000, share: 20.3 },
    ]);
    expect(await getBreakdown(FEB, 'asal')).toMatchObject([
      { key: 'artikel', label: 'Artikel', amount: 9_800_000 },
      { key: 'instagram', label: 'Instagram', amount: 2_500_000 },
    ]);
    expect((await getInvoice(second.id))!.invoice).toMatchObject({ remaining: 4_000_000, state: 'terlambat', cashPaid: 4_000_000 });
  });

  it('adds up to the same figures in every breakdown, list and chart', async () => {
    await addF1();
    for (const period of [JAN, FEB]) {
      const { income, expense, outstanding, asOf } = await getFinanceSummary(period, TODAY);
      for (const by of ['unit', 'klien', 'model', 'asal'] as const) expect(total(await amounts(period, by))).toBe(income.current);
      expect(total(await amounts(period, 'kategori'))).toBe(expense.current);
      expect(await counted({ paidIn: period })).toBe(income.current);
      expect(await counted({ openAt: asOf })).toBe(outstanding.current);
      const spent = await listExpenses({ period, fund: 'bisnis' });
      expect(spent.items.reduce((sum, item) => sum + item.amount, 0)).toBe(expense.current);
    }
    // One row of a breakdown opens the invoices behind it.
    expect(await counted({ paidIn: JAN, unit: 'creative' })).toBe(6_000_000);
    expect(await counted({ paidIn: FEB, source: 'artikel' })).toBe(9_800_000);
    expect(await counted({ paidIn: FEB, model: 'tanpa-model' })).toBe(12_300_000);
    const series = await getCashflowSeries('2027-03', 12);
    expect(series.map(({ period }) => period)).toEqual(Array.from({ length: 12 }, (_, n) => shiftPeriod('2026-04', n)));
    for (const month of series) {
      const { income, expense, net } = await getFinanceSummary(month.period, TODAY);
      expect(month).toEqual({ period: month.period, income: income.current, expense: expense.current, net: net.current });
    }
  });

  it('has a loss, months without anything, and no pass-through money before there is any', async () => {
    setToday(TODAY);
    expect(await getFinanceSummary('2027-03', TODAY)).toMatchObject({
      asOf: TODAY,
      income: { current: 0, deltaPercent: null },
      outstanding: { current: 0, invoices: 0, overdue: 0 },
      passthrough: null,
    });
    await spend('2027-02-10', 'tools', 700_000);
    expect((await getFinanceSummary(FEB, TODAY)).net).toEqual({ current: -700_000, previous: 0, deltaAmount: -700_000, deltaPercent: null });
    expect(await getBreakdown(FEB, 'unit')).toEqual([]);
  });

  it('takes what was written off out of the open amount from that day on, never into income', async () => {
    const { second } = await addF1();
    const { invoice } = (await getInvoice(second.id))!;
    await done(writeOffInvoice(second.id, { writtenOffOn: '2027-02-20', reason: 'Klien tutup' }, invoice.revision, state.actor, op()));
    const february = await getFinanceSummary(FEB, TODAY);
    expect(february.outstanding).toMatchObject({ current: 0, previous: 8_000_000, invoices: 0, overdue: 0 });
    expect(february.income.current).toBe(12_300_000);
    expect(await counted({ openAt: '2027-02-19' })).toBe(4_000_000);
  });

  it('counts a payment that is recorded half an hour after midnight in Jakarta in the new month', async () => {
    await saveProfile();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-31T17:30:00Z') });
    const client = await addClient();
    const invoice = await done(issue(await draft(client.id, [line(1_000)]), '2027-01-20', '2027-02-03'));
    await done(pay(invoice.id, todayJakarta(), 1_000));
    expect((await getCashflowSeries(FEB, 2)).map(({ income }) => income)).toEqual([0, 1_000]);
  });

  it('works out the profit of a project from its own invoices and expenses', async () => {
    const { second } = await addF1();
    const project = await done(
      createProject(
        { clientId: second.clientId, name: 'Iklan', model: 'grow', units: ['growth'], startOn: '2027-02-01' },
        state.actor,
        op(),
      ),
    );
    const invoice = await done(
      saveInvoiceDraft(
        { clientId: second.clientId, projectId: project.id, lines: [line(1_000_000), line(500_000, { kind: 'titipan' })] },
        state.actor,
        op(),
      ),
    );
    await done(issue(invoice, '2027-03-01', '2027-03-15'));
    await done(pay(invoice.id, '2027-03-02', 1_500_000));
    await spend('2027-03-02', 'freelancer', 400_000, { projectId: project.id });
    await spend('2027-03-02', 'iklan', 300_000, { projectId: project.id, fund: 'titipan' });
    expect(await getProjectProfit(project.id)).toEqual({ income: 1_000_000, expense: 400_000, profit: 600_000 });
    expect(await getBreakdown('2027-03', 'model')).toMatchObject([{ key: 'grow', label: 'Grow', amount: 1_000_000 }]);
  });

  it('agrees with a separate count over 12 months of random data', async () => {
    setToday('2027-12-31');
    await saveProfile();
    let seed = 11;
    const random = (max: number) => (seed = (seed * 48_271) % 2_147_483_647) % max;
    const day = (from = 1) => `2027-${String(from + random(13 - from)).padStart(2, '0')}-${String(1 + random(28)).padStart(2, '0')}`;
    const client = await addClient();
    for (let n = 0; n < 12; n += 1) {
      const lines = [line(1 + random(9_999_991)), line(1 + random(999_983), { unit: 'growth', kind: n % 3 ? 'jasa' : 'titipan' })];
      const issueOn = day();
      const invoice = await done(issue(await draft(client.id, lines), issueOn, issueOn));
      let left = invoice.total;
      for (let m = 0; m < 3; m += 1) {
        const cash = 1 + random(Math.floor(left / 2));
        const paid = await pay(invoice.id, day(), cash, { withheldAmount: random(1_000) });
        if (paid.ok) left -= cash + paid.value.withheldAmount;
      }
      if (n % 4 === 0) {
        const { invoice: now } = (await getInvoice(invoice.id))!;
        await done(writeOffInvoice(invoice.id, { writtenOffOn: day(), reason: 'Uji' }, now.revision, state.actor, op()));
      }
      await spend(day(), 'tools', 1 + random(500_009));
    }
    for (let month = 1; month <= 12; month += 1) {
      const period = `2027-${String(month).padStart(2, '0')}`;
      const { income, expense, outstanding, asOf } = await getFinanceSummary(period, '2027-12-31');
      const [service] = await state.sql`
        SELECT coalesce(sum(cash), 0)::text AS cash FROM (
          SELECT (SELECT sum(a.cash_amount) FROM payment_allocations a, invoice_lines l
                  WHERE a.payment_id = p.id AND l.id = a.invoice_line_id AND l.kind = 'jasa') AS cash
          FROM payments p WHERE p.status = 'sah' AND left(p.received_on::text, 7) = ${period}) x`;
      const [spent] = await state.sql`
        SELECT coalesce(sum(amount), 0)::text AS amount FROM expenses WHERE left(spent_on::text, 7) = ${period} AND fund = 'bisnis'`;
      const [open] = await state.sql`
        SELECT ((SELECT coalesce(sum(total), 0) FROM invoices WHERE status = 'terbit' AND issue_on <= ${asOf}::date)
          - (SELECT coalesce(sum(p.cash_amount + p.withheld_amount), 0) FROM payments p JOIN invoices i ON i.id = p.invoice_id
             WHERE p.status = 'sah' AND p.received_on <= ${asOf}::date AND i.issue_on <= ${asOf}::date)
          - (SELECT coalesce(sum(written_off_amount), 0) FROM invoices
             WHERE written_off_on <= ${asOf}::date AND issue_on <= ${asOf}::date))::text AS amount`;
      expect([income.current, expense.current, outstanding.current].map(String), period).toEqual([
        service!.cash,
        spent!.amount,
        open!.amount,
      ]);
    }
    // The split over the lines never loses or adds anything.
    const [difference] = await state.sql`
      SELECT count(*)::int AS wrong FROM payments p
      JOIN (SELECT payment_id, sum(cash_amount) AS cash, sum(withheld_amount) AS withheld FROM payment_allocations GROUP BY 1) a
        ON a.payment_id = p.id
      WHERE a.cash <> p.cash_amount OR a.withheld <> p.withheld_amount`;
    expect(difference!.wrong).toBe(0);
  }, 30_000);
});
