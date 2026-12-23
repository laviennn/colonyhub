'use client';

import { useState } from 'react';
import type { ProposalStatus } from '@colonyhub/content/business';
import { Fact, formatMoment, useNotice } from '../shared';
import { ConfirmDialog } from './ConfirmDialog';
import { DECISION_LABELS, LINK_STATE_LABELS } from './labels';
import type { LinkView } from './types';

const STATE_BADGES: Record<LinkView['state'], string> = {
  aktif: 'cc-badge--contacted',
  diputuskan: 'cc-badge--published',
  kedaluwarsa: 'cc-badge--archived',
  dicabut: 'cc-badge--closed',
};

/** The links the client got and what they answered, the newest first. */
export function DecisionPanel({
  links,
  status,
  canManage,
  onReissue,
}: {
  links: LinkView[];
  status: ProposalStatus;
  /** `publish`: replaces and closes links. */
  canManage: boolean;
  onReissue: (linkId: string) => void;
}) {
  const notify = useNotice();
  const [closing, setClosing] = useState<LinkView | null>(null);
  const [newest, ...older] = links;
  if (!newest) return null;
  const isAnswered = closing?.state === 'diputuskan';

  const isRenewable =
    status === 'terkirim' &&
    newest.decisions.length === 0 &&
    (newest.state === 'aktif' || (newest.state === 'dicabut' && newest.revokeReason === 'manual'));
  return (
    <section className="cc-card cc-stack" aria-labelledby="proposal-answer">
      <h2 id="proposal-answer" className="cc-card-title">
        Tautan dan jawaban klien
      </h2>
      <LinkFacts link={newest} />
      {canManage && newest.revokeReason !== 'diganti' ? (
        <div className="cc-actions">
          {isRenewable ? (
            <button type="button" className="cc-btn cc-btn--ghost" onClick={() => onReissue(newest.id)}>
              Buat tautan baru
            </button>
          ) : null}
          {newest.state === 'aktif' || newest.state === 'diputuskan' ? (
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setClosing(newest)}>
              {newest.state === 'aktif' ? 'Cabut tautan' : 'Tutup tautan'}
            </button>
          ) : null}
        </div>
      ) : null}
      {older.length > 0 ? (
        <details className="cc-history">
          <summary>Versi sebelumnya ({older.length})</summary>
          <ul className="cc-stack">
            {older.map((link) => (
              <li key={link.id}>
                <LinkFacts link={link} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <ConfirmDialog
        open={closing !== null}
        title={isAnswered ? 'Tutup tautan' : 'Cabut tautan'}
        submitLabel={isAnswered ? 'Tutup tautan' : 'Cabut tautan'}
        isDanger
        mutation={{
          method: 'POST',
          url: `/api/business/review-links/${closing?.id}/revoke`,
          body: isAnswered ? { confirmDecided: true } : {},
        }}
        onClose={() => setClosing(null)}
        onDone={() => {
          setClosing(null);
          notify(isAnswered ? 'Tautan ditutup. Jawaban klien tetap tercatat.' : 'Tautan dicabut.');
        }}
      >
        {isAnswered ? (
          <p>
            Klien tidak bisa membuka dokumen ini lagi, dan tautannya tidak bisa dibuat ulang. Jawaban klien tetap
            tercatat.
          </p>
        ) : (
          <p>
            Klien tidak bisa membuka proposal ini lagi. Selama proposalnya masih berlaku, Anda bisa membuat tautan baru.
          </p>
        )}
      </ConfirmDialog>
    </section>
  );
}

function LinkFacts({ link }: { link: LinkView }) {
  return (
    <div className="cc-stack cc-stack--tight">
      <p className="cc-list-meta">
        <span>Versi {link.versionNo}</span>
        <span className={`cc-badge ${STATE_BADGES[link.state]}`}>{LINK_STATE_LABELS[link.state]}</span>
        {link.revokeReason === 'diganti' ? <span>Proposal diubah setelah dikirim</span> : null}
      </p>
      <dl className="cc-facts cc-facts--wide">
        <Fact term="Dikirim">{formatMoment(link.createdAt)}</Fact>
        <Fact term="Pertama dibuka" empty="Belum dibuka">
          {link.firstOpenedAt ? formatMoment(link.firstOpenedAt) : null}
        </Fact>
        {link.decisions.length === 0 ? (
          <Fact term="Jawaban bisa dikirim sampai">{formatMoment(link.expiresAt)}</Fact>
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
