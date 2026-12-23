import Link from 'next/link';
import type { ReactNode } from 'react';
import { formatRupiah, type Compared } from '@colonyhub/content/business';
import type { FinanceSummary } from '@colonyhub/db';
import { comparisonText } from './figures';
import { listHref, type FinanceParams } from './params';

/** The four figures of the month. Net income stands apart from what comes in and what goes out. */
export function KpiCards({ summary, params }: { summary: FinanceSummary; params: FinanceParams }) {
  const { income, expense, net, outstanding, previous } = summary;
  const toIncome = listHref(params, 'invoice', { dari: 'pemasukan' });
  const toExpense = listHref(params, 'pengeluaran', { dana: 'bisnis' });
  return (
    <section aria-label="Ringkasan bulan ini" className="cc-fin-cards">
      <Card title="Pemasukan" figure={income} previous={previous} href={toIncome} />
      <Card title="Pengeluaran" figure={expense} previous={previous} href={toExpense} />
      <Card title="Bersih" figure={net} previous={previous} isMain>
        {net.current < 0 ? <p className="cc-fin-minus">Minus bulan ini</p> : null}
        <p>
          <Link href={toIncome}>masuk</Link> − <Link href={toExpense}>keluar</Link>
        </p>
      </Card>
      <Card
        title="Belum dibayar"
        figure={outstanding}
        previous={previous}
        href={listHref(params, 'invoice', { dari: 'belum-dibayar' })}
      >
        <p>
          {outstanding.invoices} invoice, {outstanding.overdue} terlambat
        </p>
      </Card>
    </section>
  );
}

function Card({
  title,
  figure,
  previous,
  href,
  isMain = false,
  children,
}: {
  title: string;
  figure: Compared;
  previous: string;
  /** The records behind the figure. The whole card opens them. */
  href?: string;
  isMain?: boolean;
  children?: ReactNode;
}) {
  const { amount, detail } = comparisonText(figure, previous);
  return (
    <article className={`cc-fin-card${isMain ? ' cc-fin-card--main' : ''}`} aria-label={title}>
      <h2>{href ? <Link href={href}>{title}</Link> : title}</h2>
      <p className="cc-fin-amount">{formatRupiah(figure.current)}</p>
      <p>
        {amount}
        <br />
        {detail}
      </p>
      {children}
    </article>
  );
}
