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
        Link and client answer
      </h2>
      <LinkFacts link={newest} />
      {canManage && newest.revokeReason !== 'diganti' ? (
        <div className="cc-actions">
          {isRenewable ? (
            <button type="button" className="cc-btn cc-btn--ghost" onClick={() => onReissue(newest.id)}>
              Create new link
            </button>
          ) : null}
          {newest.state === 'aktif' || newest.state === 'diputuskan' ? (
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setClosing(newest)}>
              {newest.state === 'aktif' ? 'Revoke link' : 'Close link'}
            </button>
          ) : null}
        </div>
      ) : null}
      {older.length > 0 ? (
        <details className="cc-history">
          <summary>Previous versions ({older.length})</summary>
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
        title={isAnswered ? 'Close link' : 'Revoke link'}
        submitLabel={isAnswered ? 'Close link' : 'Revoke link'}
        isDanger
        mutation={{
          method: 'POST',
          url: `/api/business/review-links/${closing?.id}/revoke`,
          body: isAnswered ? { confirmDecided: true } : {},
        }}
        onClose={() => setClosing(null)}
        onDone={() => {
          setClosing(null);
          notify(isAnswered ? 'Link closed. The answer of the client is kept.' : 'Link revoked.');
        }}
      >
        {isAnswered ? (
          <p>
            The client can no longer open this document, and the link cannot be made again. The answer of the client is kept.
          </p>
        ) : (
          <p>
            The client can no longer open this proposal. While the proposal is still valid, you can create a new link.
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
        <span>Version {link.versionNo}</span>
        <span className={`cc-badge ${STATE_BADGES[link.state]}`}>{LINK_STATE_LABELS[link.state]}</span>
        {link.revokeReason === 'diganti' ? <span>Proposal changed after it was sent</span> : null}
      </p>
      <dl className="cc-facts cc-facts--wide">
        <Fact term="Sent">{formatMoment(link.createdAt)}</Fact>
        <Fact term="First opened" empty="Not opened yet">
          {link.firstOpenedAt ? formatMoment(link.firstOpenedAt) : null}
        </Fact>
        {link.decisions.length === 0 ? (
          <Fact term="Answers accepted until">{formatMoment(link.expiresAt)}</Fact>
        ) : null}
      </dl>
      {link.decisions.map((answer) => (
        <div key={answer.decidedAt} className="cc-answer">
          <p>
            <strong>{DECISION_LABELS[answer.decision]}</strong> by {answer.decidedByName}
          </p>
          <p className="cc-list-meta">{formatMoment(answer.decidedAt)}</p>
          {answer.note ? <p className="cc-multiline">{answer.note}</p> : null}
        </div>
      ))}
    </div>
  );
}
