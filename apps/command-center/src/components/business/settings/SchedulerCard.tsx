import type { WorkerRunView } from '@colonyhub/db';
import { formatMoment } from '../shared/dates';

const RUN_LABELS: Record<WorkerRunView['job'], string> = {
  'business-daily': 'Daily jobs',
  'publish-scheduled': 'Article publishing',
};
const JOB_LABELS: Record<string, string> = {
  'expire-proposals': 'Proposal expiry',
  'retainer-drafts': 'Retainer draft invoices',
  'morning-digest': 'Morning summary',
  'rate-limits': 'Clean up rate limits',
  'worker-runs': 'Clean up scheduler records',
  'stored-files': 'Clean up files',
};
const COUNT_LABELS: Record<string, string> = {
  expired: 'expired',
  created: 'created',
  ended: 'ended',
  skipped: 'skipped',
  sent: 'sent',
  empty: 'empty',
  failed: 'failed',
  removed: 'deleted',
  left: 'left',
  publishedCount: 'published',
  failedCount: 'failed to publish',
  revalidationSent: 'refreshes sent',
  revalidationFailed: 'refreshes failed',
};

/** The counts of a summary in words. An error is only named, as it was stored. */
function countsText(counts: unknown): string {
  if (typeof counts !== 'object' || counts === null) return '';
  return Object.entries(counts)
    .flatMap(([name, value]) => {
      if (name === 'error') return [`failed (${String(value)})`];
      return typeof value === 'number' ? [`${value} ${COUNT_LABELS[name] ?? name}`] : [];
    })
    .join(', ');
}

function statusOf({ finishedAt, status }: WorkerRunView): { text: string; badge: string } {
  if (!finishedAt) return { text: 'Not finished or interrupted', badge: 'review' };
  return status === 'ok' ? { text: 'Succeeded', badge: 'published' } : { text: 'Failed', badge: 'review' };
}

/** For superadmin: whether the work that nobody starts by hand is still being done. */
export function SchedulerCard({ runs, isLate }: { runs: WorkerRunView[]; isLate: boolean }) {
  return (
    <section id="scheduler" className="cc-card cc-stack" aria-labelledby="scheduler-title">
      <h2 id="scheduler-title" className="cc-card-title">
        Scheduler
      </h2>
      {isLate ? (
        <p className="cc-alert cc-alert--error">
          The daily jobs have not succeeded for 26 hours. Check the scheduler that calls /api/cron/business-daily.
        </p>
      ) : null}
      {runs.length === 0 ? <p className="cc-ss-muted">No job has run yet.</p> : null}
      <ul className="cc-list">
        {runs.map((run) => {
          const { text, badge } = statusOf(run);
          const { jobs } = run.summary;
          const parts =
            jobs && typeof jobs === 'object'
              ? Object.entries(jobs).map(([name, counts]) => `${JOB_LABELS[name] ?? name}: ${countsText(counts)}`)
              : [countsText(run.summary)].filter(Boolean);
          return (
            <li key={run.job} className="cc-list-row">
              <div className="cc-list-main">
                <h3 className="cc-list-title">{RUN_LABELS[run.job]}</h3>
                <p className="cc-ss-muted">{formatMoment(run.finishedAt ?? run.startedAt)}</p>
                {parts.length > 0 ? (
                  <ul className="cc-bullets cc-ss-muted">
                    {parts.map((part) => (
                      <li key={part}>{part}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
              <span className={`cc-badge cc-badge--${badge}`}>{text}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
