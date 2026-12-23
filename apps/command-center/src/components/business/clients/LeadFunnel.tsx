import type { LeadSource, Period } from '@colonyhub/content/business';
import { EmptyState, formatPeriod, SOURCE_LABELS } from '../shared';

type Row = { source: LeadSource; masuk: number; konsultasi: number; proposal: number; menang: number };

const STEPS = { masuk: 'Received', konsultasi: 'Consultation', proposal: 'Proposal', menang: 'Won' } as const;
const STEP_KEYS = Object.keys(STEPS) as (keyof typeof STEPS)[];

export function LeadFunnel({ from, to, rows }: { from: Period; to: Period; rows: Row[] }) {
  const total = (step: keyof typeof STEPS) => rows.reduce((sum, row) => sum + row[step], 0);
  return (
    <section className="cc-card" aria-labelledby="lead-funnel">
      <div className="cc-card-head">
        <h2 id="lead-funnel" className="cc-card-title">
          Lead sources
        </h2>
        <p className="cc-ss-muted">
          Received from {formatPeriod(from)} to {formatPeriod(to)}
        </p>
      </div>
      {total('masuk') === 0 ? (
        <EmptyState>No leads came in during these three months.</EmptyState>
      ) : (
        <>
          <table className="cc-table">
            <thead>
              <tr>
                <th scope="col">Source</th>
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
                <th scope="row">All</th>
                {STEP_KEYS.map((step) => (
                  <td key={step}>{total(step)}</td>
                ))}
              </tr>
            </tfoot>
          </table>
          <p className="cc-ss-muted">
            A lead counts in every stage it has reached, even when it was lost in the end.
          </p>
        </>
      )}
    </section>
  );
}
