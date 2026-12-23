import Link from 'next/link';
import { BREAKDOWNS, formatRupiah } from '@colonyhub/content/business';
import type { BreakdownRow } from '@colonyhub/db';
import { EmptyState, formatPeriod } from '../shared';
import { percentText } from './figures';
import { BREAKDOWN_LABELS } from './labels';
import { breakdownHref, financeHref, type FinanceParams } from './params';

/** One figure of the month in parts. Every part opens the records behind it. */
export function BreakdownTable({ rows, total, params }: { rows: BreakdownRow[]; total: number; params: FinanceParams }) {
  const { rincian, bulan } = params;
  const figure = rincian === 'kategori' ? 'Pengeluaran' : 'Pemasukan';
  return (
    <section className="cc-card cc-stack" aria-labelledby="finance-breakdown">
      <h2 id="finance-breakdown" className="cc-card-title">
        Rincian {figure}
      </h2>
      <nav aria-label="Rincian menurut" className="cc-filters">
        {BREAKDOWNS.map((by) => (
          <Link
            key={by}
            href={financeHref({ ...params, rincian: by })}
            scroll={false}
            className="cc-pill"
            aria-current={by === rincian ? 'page' : undefined}
          >
            {BREAKDOWN_LABELS[by]}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState>
          Belum ada {figure.toLowerCase()} di {formatPeriod(bulan)}.
        </EmptyState>
      ) : (
        <table className="cc-table">
          <thead>
            <tr>
              <th scope="col">{BREAKDOWN_LABELS[rincian]}</th>
              <th scope="col">Jumlah</th>
              <th scope="col">Bagian</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, label, amount, share }) => (
              <tr key={key}>
                <th scope="row">
                  <Link href={breakdownHref(params, key)} className="cc-text-link">
                    {label}
                  </Link>
                </th>
                <td>{formatRupiah(amount)}</td>
                <td>{percentText(share)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{figure}</th>
              <td>{formatRupiah(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      )}
    </section>
  );
}
