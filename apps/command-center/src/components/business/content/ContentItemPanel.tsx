'use client';

import { useId, useState } from 'react';
import { canMoveContent, CONTENT_STATUSES, contentMoveNeedsConfirm, type ContentStatus } from '@colonyhub/content/business';
import { Fact, formatDate, RefusalAlert, useMutation, type Refusal } from '../shared';
import { ContentItemForm } from './ContentItemForm';
import { CONTENT_STATUS_LABELS, MOVE_LABELS } from './labels';
import { ContentStatusBadge, placeOf } from './parts';
import type { ContentAccess, ContentItem } from './types';

/** These statuses have a way of their own: sending to the client, and cancelling. */
const isStep = (status: ContentStatus) => status !== 'menunggu_klien' && status !== 'batal';

type Mode = 'read' | 'edit' | { move: ContentStatus };

/** One item in a side panel: what it is, and every step it can take from here. */
export function ContentItemPanel({
  item,
  access,
  onDone,
}: {
  item: ContentItem;
  access: ContentAccess;
  onDone: (notice: string) => void;
}) {
  const [mode, setMode] = useState<Mode>('read');
  const { busy, send } = useMutation();
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const steps = CONTENT_STATUSES.filter((status) => isStep(status) && canMoveContent(item.status, status));

  if (mode === 'edit') {
    return (
      <ContentItemForm
        item={item}
        onCancel={() => setMode('read')}
        onSaved={(saved) =>
          onDone(saved.needsResend ? 'Konten tersimpan. Isinya berubah, jadi kirim lagi ke klien.' : 'Konten tersimpan.')
        }
      />
    );
  }
  if (typeof mode === 'object') {
    return <MoveForm item={item} to={mode.move} onCancel={() => setMode('read')} onDone={onDone} />;
  }

  const go = async (status: ContentStatus) => {
    const needsMore = contentMoveNeedsConfirm(item.status, status) || status === 'batal' || (status === 'tayang' && !item.publishedUrl);
    setRefusal(null);
    if (needsMore) return setMode({ move: status });
    const answer = await send({
      method: 'POST',
      url: `/api/business/content-items/${item.id}/move`,
      body: { expectedRevision: item.revision, status },
    });
    if (answer?.ok) onDone(`Dipindahkan ke ${CONTENT_STATUS_LABELS[status]}.`);
    else if (answer) setRefusal(answer);
  };

  return (
    <div className="cc-stack">
      <div className="cc-lead-top">
        <p className="cc-lead-title">{item.title}</p>
        <p className="cc-list-meta">
          <ContentStatusBadge item={item} />
        </p>
      </div>
      {item.needsResend ? (
        <p className="cc-alert cc-alert--error">
          Klien tidak bisa menjawab konten ini: isinya berubah setelah dikirim, atau tautannya sudah tidak berlaku. Kirim
          lagi lewat tombol Kirim untuk disetujui di kalender klien ini.
        </p>
      ) : null}
      {refusal ? <RefusalAlert refusal={refusal} /> : null}
      <div className="cc-actions">
        {access.edit && item.status !== 'batal' ? (
          <>
            <button type="button" className="cc-btn cc-btn--navy" data-autofocus onClick={() => setMode('edit')}>
              Ubah
            </button>
            {steps.map((status) => (
              <button key={status} type="button" className="cc-btn cc-btn--ghost" aria-disabled={busy} onClick={() => go(status)}>
                {status === 'dijadwalkan' && item.status === 'tayang' ? 'Batalkan status tayang' : MOVE_LABELS[status]}
              </button>
            ))}
          </>
        ) : null}
        {access.delete && canMoveContent(item.status, 'batal') ? (
          <button type="button" className="cc-btn cc-btn--danger" onClick={() => go('batal')}>
            Batalkan konten
          </button>
        ) : null}
      </div>
      {item.clientNote ? (
        <div className="cc-answer">
          <p className="cc-section-title">Pesan klien</p>
          <p className="cc-multiline">{item.clientNote}</p>
        </div>
      ) : null}
      <dl className="cc-facts">
        <Fact term="Klien">{item.clientName}</Fact>
        <Fact term="Kanal dan format">{placeOf(item)}</Fact>
        <Fact term="Rencana tayang" empty="Belum dijadwalkan">
          {item.plannedOn
            ? `${formatDate(item.plannedOn)}${item.plannedTime ? `, ${item.plannedTime.replace(':', '.')} WIB` : ''}`
            : null}
        </Fact>
        <Fact term="Caption">{item.caption}</Fact>
        <Fact term="Aset">{item.assetUrl ? <Outside href={item.assetUrl} /> : null}</Fact>
        {item.publishedUrl ? (
          <Fact term="Sudah tayang di">
            <Outside href={item.publishedUrl} />
          </Fact>
        ) : null}
        <Fact term="Proyek" empty="Tanpa proyek">
          {item.projectName}
        </Fact>
        <Fact term="Penanggung jawab" empty="Belum ada">
          {item.assigneeName}
        </Fact>
        <Fact term="Brief untuk tim">{item.brief}</Fact>
      </dl>
    </div>
  );
}

const Outside = ({ href }: { href: string }) => (
  <a href={href} target="_blank" rel="noreferrer" className="cc-text-link">
    {href}
    <span className="cc-sr"> (tab baru)</span>
  </a>
);

/** A step that needs a word more: a link, or a confirmation. */
function MoveForm({
  item,
  to,
  onCancel,
  onDone,
}: {
  item: ContentItem;
  to: ContentStatus;
  onCancel: () => void;
  onDone: (notice: string) => void;
}) {
  const id = useId();
  const { busy, send } = useMutation();
  const [publishedUrl, setPublishedUrl] = useState('');
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const isCancelling = to === 'batal';
  const isSkipping = contentMoveNeedsConfirm(item.status, to);
  const issue = refusal?.issues.publishedUrl;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const url = `/api/business/content-items/${item.id}`;
    const answer = await send(
      isCancelling
        ? { method: 'POST', url: `${url}/cancel`, body: { expectedRevision: item.revision } }
        : {
            method: 'POST',
            url: `${url}/move`,
            body: {
              expectedRevision: item.revision,
              status: to,
              ...(publishedUrl.trim() && { publishedUrl: publishedUrl.trim() }),
              ...(isSkipping && { confirmSkipApproval: true }),
            },
          },
    );
    if (answer?.ok) onDone(isCancelling ? 'Konten dibatalkan.' : `Dipindahkan ke ${CONTENT_STATUS_LABELS[to]}.`);
    else if (answer) setRefusal(answer);
  };

  return (
    <form className="cc-form" noValidate onSubmit={submit} aria-label={isCancelling ? 'Batalkan konten' : MOVE_LABELS[to]}>
      <p className="cc-lead-title">{item.title}</p>
      {isCancelling ? <p>Konten ini hilang dari kalender dan tidak bisa dipakai lagi.</p> : null}
      {isSkipping ? (
        <p>
          <strong>Klien belum menyetujui konten ini.</strong> Jika dilanjutkan, riwayat mencatat bahwa Anda melewati
          persetujuan klien{item.status === 'menunggu_klien' ? ', dan klien tidak bisa menjawabnya lagi' : ''}.
        </p>
      ) : null}
      {refusal && !issue ? <RefusalAlert refusal={refusal} /> : null}
      {to === 'tayang' ? (
        <div className="cc-field">
          <label htmlFor={id}>Tautan konten yang tayang</label>
          <input
            id={id}
            type="url"
            className="cc-input"
            data-autofocus
            autoFocus
            autoComplete="off"
            aria-required
            aria-invalid={issue ? true : undefined}
            aria-describedby={issue ? `${id}-error` : undefined}
            maxLength={2048}
            placeholder="https://"
            value={publishedUrl}
            onChange={(event) => setPublishedUrl(event.target.value)}
          />
          {issue ? (
            <p id={`${id}-error`} role="alert" className="cc-ss-error">
              {issue}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="cc-actions cc-form-actions">
        <button
          type="submit"
          className={`cc-btn ${isCancelling ? 'cc-btn--danger' : 'cc-btn--navy'}`}
          autoFocus={to !== 'tayang'}
          aria-disabled={busy}
        >
          {busy ? 'Sebentar…' : isCancelling ? 'Batalkan konten' : isSkipping ? 'Lanjut tanpa persetujuan' : 'Simpan'}
        </button>
        <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={busy} onClick={() => (busy ? undefined : onCancel())}>
          Kembali
        </button>
      </div>
    </form>
  );
}
