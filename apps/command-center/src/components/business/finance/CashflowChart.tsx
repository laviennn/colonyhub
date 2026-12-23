'use client';

import { useState } from 'react';
import { formatRupiah } from '@colonyhub/content/business';
import type { CashflowMonth } from '@colonyhub/db';
import { formatPeriod } from '../shared';
import { chartTop, shortAmount, shortMonth } from './figures';

/* The units of the drawing. It is stretched to the card, so its texts stand outside of it. */
const HEIGHT = 200;
const MONTH = 40;
const BAR = 14;
const GAP = 5;

/** What came in and went out in twelve months, as bars or as a table. */
export function CashflowChart({ series }: { series: CashflowMonth[] }) {
  const [isTable, setIsTable] = useState(false);
  const top = chartTop(series.flatMap(({ income, expense }) => [income, expense]));
  const heightOf = (amount: number) => (amount / top) * HEIGHT;
  const first = series[0]!;
  const last = series.at(-1)!;
  return (
    <section className="cc-card cc-stack" aria-labelledby="finance-chart">
      <div className="cc-section-head">
        <h2 id="finance-chart" className="cc-card-title">
          In and out, 12 months
        </h2>
        <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={() => setIsTable(!isTable)}>
          {isTable ? 'Show as chart' : 'Show as table'}
        </button>
      </div>
      {isTable ? (
        <table className="cc-table">
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">Received</th>
              <th scope="col">Out</th>
              <th scope="col">Net</th>
            </tr>
          </thead>
          <tbody>
            {series.map(({ period, income, expense, net }) => (
              <tr key={period}>
                <th scope="row">
                  {shortMonth(period)} {period.slice(0, 4)}
                </th>
                <td>{formatRupiah(income)}</td>
                <td>{formatRupiah(expense)}</td>
                <td>{formatRupiah(net)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          <ul className="cc-fin-legend">
            <li>
              <span className="cc-fin-key cc-fin-key--in" /> Received
            </li>
            <li>
              <span className="cc-fin-key cc-fin-key--out" /> Out
            </li>
          </ul>
          <div className="cc-fin-chart">
            <div className="cc-fin-axis" aria-hidden="true">
              <span>{shortAmount(top)}</span>
              <span>{shortAmount(top / 2)}</span>
              <span>0</span>
            </div>
            <svg
              viewBox={`0 0 ${MONTH * series.length} ${HEIGHT}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={`Bar chart of money in and out from ${formatPeriod(first.period)} to ${formatPeriod(last.period)}. The figures are in the table.`}
            >
              {[0, HEIGHT / 2, HEIGHT].map((y) => (
                <line key={y} x1={0} x2={MONTH * series.length} y1={y} y2={y} className="cc-fin-grid" />
              ))}
              {series.map(({ period, income, expense }, index) => {
                const x = index * MONTH + (MONTH - 2 * BAR - GAP) / 2;
                return (
                  <g key={period}>
                    <title>
                      {`${formatPeriod(period)}: in ${formatRupiah(income)}, out ${formatRupiah(expense)}`}
                    </title>
                    {/* The whole month reacts to the pointer, not only its bars. */}
                    <rect x={index * MONTH} y={0} width={MONTH} height={HEIGHT} fill="transparent" />
                    <rect x={x} y={HEIGHT - heightOf(income)} width={BAR} height={heightOf(income)} className="cc-fin-in" />
                    {expense > 0 ? (
                      <rect
                        x={x + BAR + GAP}
                        y={HEIGHT - heightOf(expense)}
                        width={BAR}
                        height={heightOf(expense)}
                        className="cc-fin-out"
                      />
                    ) : null}
                  </g>
                );
              })}
            </svg>
            <div className="cc-fin-months" aria-hidden="true">
              {series.map(({ period }) => (
                <span key={period}>{shortMonth(period)}</span>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
