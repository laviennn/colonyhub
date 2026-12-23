'use client';

import type { PublicContentOfClient } from '@colonyhub/db';
import { ErasePanel, RefusalAlert, useReading } from '../shared';

const REMOVED = [
  'nama, semua kontak, data tagihan, dan catatan klien',
  'isi prospek dan semua aktivitasnya',
  'layanan dan pemegang akses',
  'nama perpanjangan, dan pengingatnya berhenti',
  'konten di kalender dan brief kampanye',
];

/** Says which published work and testimonials leave the site, so nobody confirms what they could not read. */
export function AnonymizePanel({
  client,
  onlyInactive,
  onClose,
  onDone,
}: {
  /** Null keeps it closed. */
  client: { id: string; name: string } | null;
  /** From the list of inactive prospects: the months, so the server refuses anyone who is active again. */
  onlyInactive?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const url = `/api/business/clients/${client?.id}/anonymize`;
  const { data: content, error: unread, reload } = useReading<PublicContentOfClient>(client ? url : null);
  return (
    <ErasePanel
      open={client !== null}
      name={client?.name ?? ''}
      url={url}
      body={{ inactive: onlyInactive }}
      removed={content?.reports ? [...REMOVED, `${content.reports} laporan bulanan, termasuk yang sudah dibagikan`] : REMOVED}
      kept="Sumber, tahap, dan tanggal prospek tetap tersimpan tanpa nama, untuk statistik."
      isReady={content !== null && content !== undefined}
      onClose={onClose}
      onDone={onDone}
    >
      {content && content.works.length + content.testimonials.length > 0 ? (
        <div>
          <p className="cc-section-title">Ditarik dari situs, lalu dihapus</p>
          <ul className="cc-bullets">
            {content.works.map(({ title, isPublished }, index) => (
              <li key={`work-${index}`}>
                Karya &ldquo;{title}&rdquo; dengan gambarnya ({isPublished ? 'sedang terbit' : 'tidak terbit'})
              </li>
            ))}
            {content.testimonials.map(({ personName, isPublished }, index) => (
              <li key={`testimonial-${index}`}>
                Testimoni {personName} ({isPublished ? 'sedang terbit' : 'tidak terbit'})
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {unread ? (
        <RefusalAlert refusal={unread} onRetry={reload} />
      ) : content ? null : (
        <p role="status">Memeriksa karya dan testimoni…</p>
      )}
    </ErasePanel>
  );
}
