'use client';

import { useState } from 'react';
import type { ShowcaseLink } from '@colonyhub/db';
import { ConfirmDialog } from '../proposals/ConfirmDialog';
import { DECISION_LABELS } from '../proposals/labels';
import type { AsJson } from '../proposals/types';
import { Fact, formatMoment, useNotice } from '../shared';

export type LinkView = AsJson<ShowcaseLink>;

const BADGES: Record<LinkView['state'], string> = {
  aktif: 'cc-badge--contacted',
  diputuskan: 'cc-badge--published',
  kedaluwarsa: 'cc-badge--archived',
  dicabut: 'cc-badge--closed',
};

/** The links a client got for a report, a portfolio page or a testimonial, the newest first. */
export function LinkPanel({
  links,
  isReadOnly = false,
  canManage,
  canRenew,
  onReissue,
}: {
  links: LinkView[];
  /** A report is only read, so nobody waits for an answer. */
  isReadOnly?: boolean;
  canManage: boolean;
  /** What the link shows is still what is stored. */
  canRenew: boolean;
  onReissue: (linkId: string) => void;
}) {
  const notify = useNotice();
  const [closing, setClosing] = useState<LinkView | null>(null);
  const [newest, ...older] = links;
  if (!newest) return null;
  const isAnswered = closing?.state === 'diputuskan';
  const isOpen = newest.state === 'aktif' || newest.state === 'diputuskan';
  return (
    <section className="cc-card cc-stack" aria-labelledby="client-link">
      <h2 id="client-link" className="cc-card-title">
        {isReadOnly ? 'Tautan untuk klien' : 'Tautan dan jawaban klien'}
      </h2>
      <LinkFacts link={newest} isReadOnly={isReadOnly} />
      {canManage && newest.revokeReason !== 'diganti' ? (
        <div className="cc-actions">
          {canRenew && newest.decisions.length === 0 ? (
            <button type="button" className="cc-btn cc-btn--ghost" onClick={() => onReissue(newest.id)}>
              Buat tautan baru
            </button>
          ) : null}
          {isOpen ? (
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setClosing(newest)}>
              Tutup tautan
            </button>
          ) : null}
        </div>
      ) : null}
      {older.length > 0 ? (
        <details className="cc-history">
          <summary>Tautan sebelumnya ({older.length})</summary>
          <ul className="cc-stack">
            {older.map((link) => (
              <li key={link.id}>
                <LinkFacts link={link} isReadOnly={isReadOnly} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <ConfirmDialog
        open={closing !== null}
        title="Tutup tautan"
        submitLabel="Tutup tautan"
        isDanger
        mutation={{
          method: 'POST',
          url: `/api/business/review-links/${closing?.id}/revoke`,
          body: isAnswered ? { confirmDecided: true } : {},
        }}
        onClose={() => setClosing(null)}
        onDone={() => {
          setClosing(null);
          notify('Tautan ditutup.');
        }}
      >
        <p>
          Klien tidak bisa membuka halaman ini lagi.{' '}
          {isAnswered ? 'Jawabannya tetap tercatat, dan tautannya tidak bisa dibuat ulang.' : 'Anda masih bisa membuat tautan baru.'}
        </p>
      </ConfirmDialog>
    </section>
  );
}

function stateText({ state, revokeReason }: LinkView, isReadOnly: boolean): string {
  if (state === 'aktif') return isReadOnly ? 'Bisa dibaca' : 'Menunggu jawaban';
  if (state === 'diputuskan') return 'Sudah dijawab';
  if (state === 'kedaluwarsa') return 'Tautan kedaluwarsa';
  return revokeReason === 'diganti' ? 'Tidak berlaku, isinya sudah diubah' : 'Tautan ditutup';
}

function LinkFacts({ link, isReadOnly }: { link: LinkView; isReadOnly: boolean }) {
  return (
    <div className="cc-stack cc-stack--tight">
      <p className="cc-list-meta">
        <span className={`cc-badge ${BADGES[link.state]}`}>{stateText(link, isReadOnly)}</span>
      </p>
      <dl className="cc-facts cc-facts--wide">
        <Fact term="Dibuat">{formatMoment(link.createdAt)}</Fact>
        <Fact term="Pertama dibuka" empty="Belum dibuka">
          {link.firstOpenedAt ? formatMoment(link.firstOpenedAt) : null}
        </Fact>
        {link.decisions.length === 0 ? (
          <Fact term={isReadOnly ? 'Bisa dibaca sampai' : 'Bisa dijawab sampai'}>{formatMoment(link.expiresAt)}</Fact>
        ) : null}
      </dl>
      {link.decisions.map((answer) => (
        <div key={answer.decidedAt} className="cc-answer">
          <p>
            <strong>{DECISION_LABELS[answer.decision]}</strong> oleh {answer.decidedByName}
          </p>
          <p className="cc-list-meta">{formatMoment(answer.decidedAt)}</p>
          {answer.note ? <p className="cc-multiline">{answer.note}</p> : null}
        </div>
      ))}
    </div>
  );
}
