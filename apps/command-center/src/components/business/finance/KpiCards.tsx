import Link from 'next/link';
import type { ReactNode } from 'react';
import { plural, formatRupiah, type Compared } from '@colonyhub/content/business';
import type { FinanceSummary } from '@colonyhub/db';
import { comparisonText } from './figures';
import { listHref, type FinanceParams } from './params';

/** The four figures of the month. Net income stands apart from what comes in and what goes out. */
export function KpiCards({ summary, params }: { summary: FinanceSummary; params: FinanceParams }) {
  const { income, expense, net, outstanding, previous } = summary;
  const toIncome = listHref(params, 'invoice', { dari: 'pemasukan' });
  const toExpense = listHref(params, 'pengeluaran', { dana: 'bisnis' });
  return (
    <section aria-label="This month at a glance" className="cc-fin-cards">
      <Card title="Income" figure={income} previous={previous} href={toIncome} />
      <Card title="Expenses" figure={expense} previous={previous} href={toExpense} />
      <Card title="Net" figure={net} previous={previous} isMain>
        {net.current < 0 ? <p className="cc-fin-minus">Negative this month</p> : null}
        <p>
          <Link href={toIncome}>in</Link> − <Link href={toExpense}>out</Link>
        </p>
      </Card>
      <Card
        title="Unpaid"
        figure={outstanding}
        previous={previous}
        href={listHref(params, 'invoice', { dari: 'belum-dibayar' })}
      >
        <p>
          {plural(outstanding.invoices, 'invoice')}, {outstanding.overdue} overdue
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
