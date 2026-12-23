'use client';

import Link from 'next/link';
import { useState } from 'react';
import { formatRupiah } from '@colonyhub/content/business';
import { EmptyState, Fact, formatDate, LimitNote, SidePanel, useNotice } from '../shared';
import { CampaignForm } from './CampaignForm';
import { FUND_LABELS } from './labels';
import { CampaignBadge } from './parts';
import { PayPlacementDialog } from './PayPlacementDialog';
import { PlacementForm } from './PlacementForm';
import { PlacementRow } from './PlacementRow';
import type { CampaignView, KolAccess } from './types';

type Opened = { panel: 'campaign' | 'add' } | { panel: 'placement' | 'pay'; id: string };

export function CampaignDetail({ detail, today, access }: { detail: CampaignView; today: string; access: KolAccess }) {
  const { campaign, clientName, projectName, summary, placements } = detail;
  const [opened, setOpened] = useState<Opened | null>(null);
  const notify = useNotice();
  const close = () => setOpened(null);
  const finish = (notice: string) => {
    close();
    notify(notice);
  };
  const isOpen = campaign.status === 'rencana' || campaign.status === 'berjalan';
  const placementOf = (panel: 'placement' | 'pay') =>
    (opened?.panel === panel && placements.items.find(({ id }) => id === opened.id)) || null;
  const edited = placementOf('placement');

  return (
    <>
      <div className="cc-page-head cc-client-head">
        <div>
          <Link href="/kol?bagian=kampanye" className="cc-text-link">
            Semua kampanye
          </Link>
          <h1 className="cc-anywhere">{campaign.name}</h1>
          <p className="cc-list-meta">
            <CampaignBadge status={campaign.status} />
            <span>{clientName}</span>
          </p>
        </div>
        {access.edit ? (
          <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setOpened({ panel: 'campaign' })}>
            Ubah kampanye
          </button>
        ) : null}
      </div>

      <section className="cc-card cc-stack" aria-labelledby="campaign-summary">
        <h2 id="campaign-summary" className="cc-card-title">
          Ringkasan
        </h2>
        {access.money ? <Money summary={summary} /> : null}
        <dl className="cc-facts cc-facts--wide">
          <Fact term="Kerja sama">
            {summary.placements} kreator, {summary.live} sudah tayang
          </Fact>
          <Fact term="Sumber dana honor">{FUND_LABELS[campaign.fund]}</Fact>
          <Fact term="Jadwal" empty="Belum ditentukan">
            {scheduleOf(campaign)}
          </Fact>
          <Fact term="Proyek" empty="Tanpa proyek">
            {projectName}
          </Fact>
          <Fact term="Brief">{campaign.brief}</Fact>
        </dl>
      </section>

      <section className="cc-card cc-stack" aria-labelledby="campaign-placements">
        <div className="cc-section-head">
          <h2 id="campaign-placements" className="cc-card-title">
            Kreator dan hasil
          </h2>
          {access.create && isOpen ? (
            <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setOpened({ panel: 'add' })}>
              + Tambah kerja sama
            </button>
          ) : null}
        </div>
        {placements.items.length === 0 ? (
          <EmptyState>Belum ada kreator di kampanye ini.</EmptyState>
        ) : (
          <ul className="cc-list">
            {placements.items.map((placement) => (
              <PlacementRow
                key={placement.id}
                placement={placement}
                access={access}
                onEdit={() => setOpened({ panel: 'placement', id: placement.id })}
                onPay={() => setOpened({ panel: 'pay', id: placement.id })}
              />
            ))}
          </ul>
        )}
        <LimitNote reached={placements.limitReached} count={placements.items.length} />
      </section>

      <SidePanel open={opened?.panel === 'campaign'} onClose={close} title="Ubah kampanye">
        <CampaignForm stored={detail} canSeeMoney={access.money} onCancel={close} onSaved={() => finish('Kampanye tersimpan.')} />
      </SidePanel>
      <SidePanel
        open={opened?.panel === 'add' || edited !== null}
        onClose={close}
        title={edited ? 'Ubah kerja sama' : 'Tambah kerja sama'}
      >
        <PlacementForm
          key={edited?.id}
          campaignId={campaign.id}
          placement={edited ?? undefined}
          today={today}
          canSeeMoney={access.money}
          onCancel={close}
          onSaved={() => finish('Kerja sama tersimpan.')}
        />
      </SidePanel>
      <PayPlacementDialog
        placement={placementOf('pay')}
        fund={campaign.fund}
        today={today}
        onClose={close}
        onDone={() => finish('Honor dibayar dan tercatat di Finance.')}
      />
    </>
  );
}

function scheduleOf({ startsOn, endsOn }: CampaignView['campaign']): string | null {
  if (startsOn && endsOn) return `${formatDate(startsOn)} sampai ${formatDate(endsOn)}`;
  if (startsOn) return `Mulai ${formatDate(startsOn)}`;
  return endsOn && `Sampai ${formatDate(endsOn)}`;
}

/** What was agreed on, paid and is left. Too much is a warning: the work can go on. */
function Money({ summary: { budget, agreed = 0, paid = 0, remaining } }: { summary: CampaignView['summary'] }) {
  const isOver = remaining != null && remaining < 0;
  return (
    <>
      <dl className="cc-facts cc-facts--wide cc-money-facts">
        <Fact term="Budget" empty="Belum diisi">
          {budget == null ? null : formatRupiah(budget)}
        </Fact>
        <Fact term="Disepakati">{formatRupiah(agreed)}</Fact>
        <Fact term="Dibayar">{formatRupiah(paid)}</Fact>
        <Fact term="Sisa budget" empty="Belum ada budget">
          {remaining == null ? null : formatRupiah(Math.max(remaining, 0))}
        </Fact>
      </dl>
      {isOver ? (
        <p className="cc-alert">
          Honor yang disepakati <strong>{formatRupiah(-remaining)} di atas budget</strong>. Pekerjaan tetap bisa dilanjutkan.
        </p>
      ) : null}
    </>
  );
}
