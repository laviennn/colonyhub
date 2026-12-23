'use client';

import Link from 'next/link';
import { useState } from 'react';
import { formatWhatsappDisplay } from '@colonyhub/content/business';
import { ContactLinks } from '../clients/parts';
import { ConfirmDialog } from '../proposals/ConfirmDialog';
import {
  EmptyState,
  ErasePanel,
  Fact,
  formatDate,
  LimitNote,
  RefusalAlert,
  SidePanel,
  useMutation,
  useNotice,
  type Refusal,
} from '../shared';
import { KolForm } from './KolForm';
import { KOL_STATUS_LABELS } from './labels';
import { accountName, feeText, followersText, PlacementBadge, rateText } from './parts';
import type { KolAccess, KolView } from './types';

export function KolDetail({
  detail: { kol, placements },
  isAnonymized,
  today,
  access,
}: {
  detail: KolView;
  isAnonymized: boolean;
  today: string;
  access: KolAccess;
}) {
  const notify = useNotice();
  const { busy, send } = useMutation();
  const [opened, setOpened] = useState<'edit' | 'archive' | 'remove' | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const close = () => setOpened(null);
  const finish = (notice: string) => {
    close();
    notify(notice);
  };
  const isArchived = kol.status === 'arsip';

  const reactivate = async () => {
    const { name, platforms, niches } = kol;
    const answer = await send({
      method: 'PATCH',
      url: `/api/business/kols/${kol.id}`,
      body: { expectedRevision: kol.revision, patch: { name, platforms, niches, status: 'aktif' } },
    });
    setRefusal(answer && !answer.ok ? answer : null);
    if (answer?.ok) notify('This creator is active again.');
  };

  return (
    <>
      <div className="cc-page-head cc-client-head">
        <div>
          <Link href="/kol" className="cc-text-link">
            All creators
          </Link>
          <h1 className="cc-anywhere">{kol.name}</h1>
          <p className="cc-list-meta">
            <span className={`cc-badge ${isArchived ? 'cc-badge--archived' : 'cc-badge--published'}`}>{KOL_STATUS_LABELS[kol.status]}</span>
          </p>
        </div>
        <ContactLinks contact={kol} name={kol.name} />
      </div>
      {isAnonymized ? (
        <p className="cc-alert">The personal data of this creator has been deleted. Results and fees are kept for reports.</p>
      ) : null}
      {refusal ? <RefusalAlert refusal={refusal} /> : null}

      <section className="cc-card cc-stack" aria-labelledby="kol-summary">
        <div className="cc-section-head">
          <h2 id="kol-summary" className="cc-card-title">
            Summary
          </h2>
          {isAnonymized ? null : (
            <div className="cc-actions">
              {access.edit ? (
                <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setOpened('edit')}>
                  Edit creator
                </button>
              ) : null}
              {isArchived && access.edit ? (
                <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={busy} onClick={reactivate}>
                  Reactivate
                </button>
              ) : null}
              {!isArchived && access.delete ? (
                <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setOpened('archive')}>
                  Archive
                </button>
              ) : null}
            </div>
          )}
        </div>
        <dl className="cc-facts cc-facts--wide">
          <Fact term="Accounts">
            {kol.platforms.length > 0 ? (
              <ul>
                {kol.platforms.map((account) => (
                  <li key={`${account.platform} ${account.handle}`}>
                    <strong>{accountName(account)}</strong>
                    <br />
                    {followersText(account)}
                  </li>
                ))}
              </ul>
            ) : null}
          </Fact>
          {access.money ? (
            <Fact term="Rates">
              {kol.rates && kol.rates.length > 0 ? (
                <ul>
                  {kol.rates.map((rate, index) => (
                    <li key={index}>
                      <strong>{rate.label}</strong>
                      <br />
                      {rateText(rate)}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Fact>
          ) : null}
          <Fact term="Niche">{kol.niches.join(', ')}</Fact>
          <Fact term="City">{kol.city}</Fact>
          <Fact term="WhatsApp">{kol.whatsappDigits ? formatWhatsappDisplay(kol.whatsappDigits) : null}</Fact>
          <Fact term="Email">{kol.email}</Fact>
          <Fact term="Notes">{kol.notes}</Fact>
        </dl>
      </section>

      <section className="cc-card cc-stack" aria-labelledby="kol-work">
        <h2 id="kol-work" className="cc-card-title">
          Collaborations
        </h2>
        {placements.items.length === 0 ? (
          <EmptyState>No collaborations yet. Add one from the campaign page.</EmptyState>
        ) : (
          <ul className="cc-list">
            {placements.items.map((placement) => (
              <li key={placement.id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <Link href={`/kol/kampanye/${placement.campaignId}`} className="cc-list-title cc-row-link">
                    {placement.campaignName}
                  </Link>
                  <p className="cc-client-contact">{placement.deliverable}</p>
                  <p className="cc-list-meta">
                    <PlacementBadge status={placement.status} />
                    <span>{placement.clientName}</span>
                    {access.money ? <span>{feeText(placement.agreedFee)}</span> : null}
                    {placement.dueOn ? <span>Publish by {formatDate(placement.dueOn)}</span> : null}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <LimitNote reached={placements.limitReached} count={placements.items.length} />
      </section>

      {access.delete && !isAnonymized ? (
        <section className="cc-card cc-stack" aria-labelledby="kol-remove">
          <h2 id="kol-remove" className="cc-card-title">
            Delete personal data
          </h2>
          <p className="cc-ss-muted">For a creator who asks for it. This cannot be undone.</p>
          <div className="cc-actions">
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setOpened('remove')}>
              Delete personal data
            </button>
          </div>
        </section>
      ) : null}

      <SidePanel open={opened === 'edit'} onClose={close} title="Edit creator">
        <KolForm kol={kol} today={today} canSeeMoney={access.money} onCancel={close} onSaved={() => finish('Creator saved.')} />
      </SidePanel>
      <ConfirmDialog
        open={opened === 'archive'}
        title="Archive creator"
        submitLabel="Archive"
        mutation={{ method: 'POST', url: `/api/business/kols/${kol.id}/archive`, body: { expectedRevision: kol.revision } }}
        onClose={close}
        onDone={() => finish('Creator archived.')}
      >
        <p>This creator can no longer be chosen for new collaborations. The history stays, and you can reactivate the creator later.</p>
      </ConfirmDialog>
      <ErasePanel
        open={opened === 'remove'}
        name={kol.name}
        url={`/api/business/kols/${kol.id}/anonymize`}
        removed={['name, accounts and follower counts', 'WhatsApp number, email and city', 'notes and links to their content']}
        kept="The niche, rates, results and paid fees are kept without a name, for reports."
        onClose={close}
        onDone={() => finish('Personal data deleted.')}
      />
    </>
  );
}
