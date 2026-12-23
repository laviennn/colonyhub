import Link from 'next/link';
import { formatRupiah } from '@colonyhub/content/business';
import type { FinanceSummary } from '@colonyhub/db';

/**
 * The four figures of this month. Stands in for `KpiCards` of the Finance screens until those are merged:
 * both show the same summary, so the amounts are equal.
 */
export function FinanceFigures({ summary }: { summary: FinanceSummary }) {
  const { income, expense, net, outstanding } = summary;
  return (
    <section aria-label="Ringkasan bulan ini" className="cc-kpi-grid">
      <Figure title="Pemasukan" amount={income.current} />
      <Figure title="Pengeluaran" amount={expense.current} />
      <Figure title="Bersih" amount={net.current} isMain note={net.current < 0 ? 'Minus bulan ini' : undefined} />
      <Figure
        title="Belum dibayar"
        amount={outstanding.current}
        note={`${outstanding.invoices} invoice, ${outstanding.overdue} terlambat`}
      />
    </section>
  );
}

function Figure({ title, amount, note, isMain }: { title: string; amount: number; note?: string; isMain?: boolean }) {
  return (
    <article className={`cc-kpi cc-today-figure${isMain ? ' cc-today-figure--main' : ''}`} aria-label={title}>
      <h2 className="cc-kpi-label">
        <Link href="/finance">{title}</Link>
      </h2>
      <p className="cc-kpi-value">{formatRupiah(amount)}</p>
      {note ? <p>{note}</p> : null}
    </article>
  );
}
