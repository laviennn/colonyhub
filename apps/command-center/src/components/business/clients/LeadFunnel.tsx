import type { LeadSource, Period } from '@colonyhub/content/business';
import { EmptyState, formatPeriod, SOURCE_LABELS } from '../shared';

type Row = { source: LeadSource; masuk: number; konsultasi: number; proposal: number; menang: number };

const STEPS = { masuk: 'Masuk', konsultasi: 'Konsultasi', proposal: 'Proposal', menang: 'Menang' } as const;
const STEP_KEYS = Object.keys(STEPS) as (keyof typeof STEPS)[];

export function LeadFunnel({ from, to, rows }: { from: Period; to: Period; rows: Row[] }) {
  const total = (step: keyof typeof STEPS) => rows.reduce((sum, row) => sum + row[step], 0);
  return (
    <section className="cc-card" aria-labelledby="lead-funnel">
      <div className="cc-card-head">
        <h2 id="lead-funnel" className="cc-card-title">
          Sumber prospek
        </h2>
        <p className="cc-ss-muted">
          Masuk dari {formatPeriod(from)} sampai {formatPeriod(to)}
        </p>
      </div>
      {total('masuk') === 0 ? (
        <EmptyState>Belum ada prospek yang masuk dalam tiga bulan ini.</EmptyState>
      ) : (
        <>
          <table className="cc-table">
            <thead>
              <tr>
                <th scope="col">Sumber</th>
                {STEP_KEYS.map((step) => (
                  <th key={step} scope="col">
                    {STEPS[step]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.source}>
                  <th scope="row">{SOURCE_LABELS[row.source]}</th>
                  {STEP_KEYS.map((step) => (
                    <td key={step}>{row[step]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Semua</th>
                {STEP_KEYS.map((step) => (
                  <td key={step}>{total(step)}</td>
                ))}
              </tr>
            </tfoot>
          </table>
          <p className="cc-ss-muted">
            Prospek dihitung di setiap tahap yang pernah dicapai, juga bila akhirnya kalah.
          </p>
        </>
      )}
    </section>
  );
}
