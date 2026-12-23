'use client';

import { useId, useState } from 'react';
import type { PublicContentOfClient } from '@colonyhub/db';
import { RefusalAlert, SidePanel, useMutation, useReading, type Refusal } from '../shared';

const WORD = 'hapus';

type Props = {
  /** Null keeps it closed. */
  client: { id: string; name: string } | null;
  /** From the list of inactive prospects: the months, so the server refuses anyone who is active again. */
  onlyInactive?: string;
  onClose: () => void;
  onDone: () => void;
};

/** Asks for a typed word, because nothing brings the data back. */
export function AnonymizePanel({
  client,
  ...props
}: Props) {
  return (
    <SidePanel open={client !== null} onClose={props.onClose} title="Hapus data pribadi" variant="dialog">
      {client ? <AnonymizeForm key={client.id} client={client} {...props} /> : null}
    </SidePanel>
  );
}

function AnonymizeForm({
  client,
  onlyInactive,
  onClose,
  onDone,
}: Props & { client: { id: string; name: string } }) {
  const id = useId();
  const { busy, send } = useMutation();
  const [typed, setTyped] = useState('');
  const [needsWord, setNeedsWord] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const url = `/api/business/clients/${client.id}/anonymize`;
  const { data: content, error: unread, reload } = useReading<PublicContentOfClient>(url);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const isTyped = typed.trim().toLowerCase() === WORD;
    setNeedsWord(!isTyped);
    if (!isTyped) return document.getElementById(id)?.focus();
    // Nobody confirms what they could not read.
    if (!content) return;
    const answer = await send({ method: 'POST', url, body: { inactive: onlyInactive } });
    if (!answer) return;
    if (answer.ok) return onDone();
    setRefusal(answer);
  };

  return (
    <form className="cc-form" aria-label="Hapus data pribadi" noValidate onSubmit={submit}>
      <p>
        Data pribadi <strong className="cc-anywhere">{client.name}</strong> akan dihapus. Ini tidak bisa dibatalkan.
      </p>
      <div>
        <p className="cc-section-title">Yang dihapus</p>
        <ul className="cc-bullets">
          <li>nama, semua kontak, data tagihan, dan catatan klien</li>
          <li>isi prospek dan semua aktivitasnya</li>
          <li>layanan dan pemegang akses</li>
          <li>nama perpanjangan, dan pengingatnya berhenti</li>
          {content?.reports ? <li>{content.reports} laporan bulanan, termasuk yang sudah dibagikan</li> : null}
        </ul>
      </div>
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
      {unread ? <RefusalAlert refusal={unread} onRetry={reload} /> : content ? null : <p role="status">Memeriksa karya dan testimoni…</p>}
      <p className="cc-ss-muted">Sumber, tahap, dan tanggal prospek tetap tersimpan tanpa nama, untuk statistik.</p>
      {refusal ? <RefusalAlert refusal={refusal} /> : null}
      <div className="cc-field">
        <label htmlFor={id}>Ketik {WORD} untuk melanjutkan</label>
        <input
          id={id}
          className="cc-input"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          data-autofocus
          aria-invalid={needsWord || undefined}
          aria-describedby={needsWord ? `${id}-error` : undefined}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        {needsWord ? (
          <p id={`${id}-error`} className="cc-ss-error">
            Ketik kata {WORD} dulu.
          </p>
        ) : null}
      </div>
      <div className="cc-actions cc-form-actions">
        <button type="submit" className="cc-btn cc-btn--danger" aria-disabled={busy || !content}>
          {busy ? 'Menghapus…' : 'Hapus data pribadi'}
        </button>
        <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={busy} onClick={() => (busy ? undefined : onClose())}>
          Batal
        </button>
      </div>
    </form>
  );
}
