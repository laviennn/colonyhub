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
          Masuk dan keluar, 12 bulan
        </h2>
        <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={() => setIsTable(!isTable)}>
          {isTable ? 'Lihat sebagai grafik' : 'Lihat sebagai tabel'}
        </button>
      </div>
      {isTable ? (
        <table className="cc-table">
          <thead>
            <tr>
              <th scope="col">Bulan</th>
              <th scope="col">Masuk</th>
              <th scope="col">Keluar</th>
              <th scope="col">Bersih</th>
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
              <span className="cc-fin-key cc-fin-key--in" /> Masuk
            </li>
            <li>
              <span className="cc-fin-key cc-fin-key--out" /> Keluar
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
              aria-label={`Grafik batang uang masuk dan keluar dari ${formatPeriod(first.period)} sampai ${formatPeriod(last.period)}. Angkanya ada di tabel.`}
            >
              {[0, HEIGHT / 2, HEIGHT].map((y) => (
                <line key={y} x1={0} x2={MONTH * series.length} y1={y} y2={y} className="cc-fin-grid" />
              ))}
              {series.map(({ period, income, expense }, index) => {
                const x = index * MONTH + (MONTH - 2 * BAR - GAP) / 2;
                return (
                  <g key={period}>
                    <title>
                      {`${formatPeriod(period)}: masuk ${formatRupiah(income)}, keluar ${formatRupiah(expense)}`}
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
