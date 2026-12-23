'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { formatRupiah } from '@colonyhub/content/business';
import {
  EmptyState,
  FilterSelect,
  formatDate,
  LimitNote,
  RefusalAlert,
  SearchField,
  SidePanel,
  useFilteredList,
  useSteps,
  type ListData,
} from '../shared';
import { CampaignForm } from './CampaignForm';
import { KolTabs } from './KolTabs';
import { CAMPAIGN_STATUS_LABELS } from './labels';
import { CampaignBadge } from './parts';
import type { CampaignItem, KolAccess } from './types';

const ROWS_PER_STEP = 50;
const FILTERS = ['q', 'status'] as const;

export function CampaignList({ initial, access }: { initial: ListData<CampaignItem>; access: KolAccess }) {
  const list = useFilteredList('/api/business/kol-campaigns', initial, FILTERS);
  const { items, filters, setFilter } = list;
  const { visible, more } = useSteps(items, ROWS_PER_STEP);
  const [isAdding, setIsAdding] = useState(false);
  const router = useRouter();

  return (
    <>
      <div className="cc-page-head">
        <h1>KOL &amp; Kreator</h1>
        {access.create ? (
          <button type="button" className="cc-btn cc-btn--lime" onClick={() => setIsAdding(true)}>
            + Tambah kampanye
          </button>
        ) : null}
      </div>
      <div className="cc-toolbar">
        <KolTabs current="kampanye" />
        <div className="cc-toolbar-filters" role="search" aria-label="Cari kampanye">
          <SearchField
            label="Cari kampanye"
            placeholder="Cari kampanye atau klien"
            value={filters.q}
            onChange={(value) => setFilter('q', value)}
          />
          <FilterSelect
            label="Status kampanye"
            all="Semua status"
            options={CAMPAIGN_STATUS_LABELS}
            value={filters.status}
            onChange={(value) => setFilter('status', value)}
          />
        </div>
      </div>

      <div aria-busy={list.loading} className="cc-stack">
        <p role="status" className="cc-sr">
          {list.loading ? 'Memuat…' : list.isFiltered ? `${items.length} kampanye cocok.` : ''}
        </p>
        {list.error ? (
          <RefusalAlert refusal={list.error} onRetry={list.reload} />
        ) : items.length === 0 ? (
          <EmptyState>{list.loading ? 'Memuat…' : list.isFiltered ? 'Tidak ada kampanye yang cocok.' : 'Belum ada kampanye.'}</EmptyState>
        ) : (
          <ul className="cc-list">
            {visible.map((campaign) => (
              <li key={campaign.id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <Link href={`/kol/kampanye/${campaign.id}`} className="cc-list-title cc-row-link">
                    {campaign.name}
                  </Link>
                  <p className="cc-client-contact">{campaign.clientName}</p>
                  <p className="cc-list-meta">
                    <CampaignBadge status={campaign.status} />
                    {campaign.startsOn ? <span>Mulai {formatDate(campaign.startsOn)}</span> : null}
                    {campaign.budget == null ? null : <span>Budget {formatRupiah(campaign.budget)}</span>}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {more}
        <LimitNote reached={list.limitReached} count={items.length} />
      </div>

      <SidePanel open={isAdding} onClose={() => setIsAdding(false)} title="Tambah kampanye">
        <CampaignForm
          canSeeMoney={access.money}
          onCancel={() => setIsAdding(false)}
          onSaved={({ id }) => {
            setIsAdding(false);
            router.push(`/kol/kampanye/${id}`);
          }}
        />
      </SidePanel>
    </>
  );
}
