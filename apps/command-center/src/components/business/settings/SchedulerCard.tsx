import type { WorkerRunView } from '@colonyhub/db';
import { formatMoment } from '../shared/dates';

const RUN_LABELS: Record<WorkerRunView['job'], string> = {
  'business-daily': 'Pekerjaan harian',
  'publish-scheduled': 'Penerbitan artikel',
};
const JOB_LABELS: Record<string, string> = {
  'expire-proposals': 'Proposal kedaluwarsa',
  'retainer-drafts': 'Draft invoice retainer',
  'morning-digest': 'Ringkasan pagi',
  'rate-limits': 'Bersihkan batas permintaan',
  'worker-runs': 'Bersihkan catatan penjadwal',
  'stored-files': 'Bersihkan berkas',
};
const COUNT_LABELS: Record<string, string> = {
  expired: 'kedaluwarsa',
  created: 'dibuat',
  ended: 'berakhir',
  skipped: 'dilewati',
  sent: 'terkirim',
  empty: 'kosong',
  failed: 'gagal',
  removed: 'dihapus',
  left: 'tersisa',
  publishedCount: 'terbit',
  failedCount: 'gagal terbit',
  revalidationSent: 'penyegaran terkirim',
  revalidationFailed: 'penyegaran gagal',
};

/** The counts of a summary in words. An error is only named, as it was stored. */
function countsText(counts: unknown): string {
  if (typeof counts !== 'object' || counts === null) return '';
  return Object.entries(counts)
    .flatMap(([name, value]) => {
      if (name === 'error') return [`gagal (${String(value)})`];
      return typeof value === 'number' ? [`${value} ${COUNT_LABELS[name] ?? name}`] : [];
    })
    .join(', ');
}

function statusOf({ finishedAt, status }: WorkerRunView): { text: string; badge: string } {
  if (!finishedAt) return { text: 'Belum selesai atau terputus', badge: 'review' };
  return status === 'ok' ? { text: 'Sukses', badge: 'published' } : { text: 'Gagal', badge: 'review' };
}

/** For superadmin: whether the work that nobody starts by hand is still being done. */
export function SchedulerCard({ runs, isLate }: { runs: WorkerRunView[]; isLate: boolean }) {
  return (
    <section id="scheduler" className="cc-card cc-stack" aria-labelledby="scheduler-title">
      <h2 id="scheduler-title" className="cc-card-title">
        Penjadwal
      </h2>
      {isLate ? (
        <p className="cc-alert cc-alert--error">
          Pekerjaan harian tidak sukses selama 26 jam. Periksa penjadwal yang memanggil /api/cron/business-daily.
        </p>
      ) : null}
      {runs.length === 0 ? <p className="cc-ss-muted">Belum ada pekerjaan yang pernah berjalan.</p> : null}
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
