'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  EmptyState,
  FilterSelect,
  LimitNote,
  RefusalAlert,
  SearchField,
  SidePanel,
  useFilteredList,
  useSteps,
  type ListData,
} from '../shared';
import { KolForm } from './KolForm';
import { KolTabs } from './KolTabs';
import { KOL_STATUS_LABELS, PLATFORM_LABELS } from './labels';
import { accountName, followersText, rateText } from './parts';
import type { KolAccess, KolItem } from './types';

const ROWS_PER_STEP = 50;
const FILTERS = ['q', 'platform', 'status'] as const;

export function KolList({ initial, today, access }: { initial: ListData<KolItem>; today: string; access: KolAccess }) {
  const list = useFilteredList('/api/business/kols', initial, FILTERS);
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
            + Tambah kreator
          </button>
        ) : null}
      </div>
      <div className="cc-toolbar">
        <KolTabs current="kreator" />
        <div className="cc-toolbar-filters" role="search" aria-label="Cari kreator">
          <SearchField
            label="Cari kreator"
            placeholder="Cari nama, akun, niche"
            value={filters.q}
            onChange={(value) => setFilter('q', value)}
          />
          <FilterSelect
            label="Platform"
            all="Semua platform"
            options={PLATFORM_LABELS}
            value={filters.platform}
            onChange={(value) => setFilter('platform', value)}
          />
          <FilterSelect
            label="Status kreator"
            all="Semua status"
            options={KOL_STATUS_LABELS}
            value={filters.status}
            onChange={(value) => setFilter('status', value)}
          />
        </div>
      </div>

      <div aria-busy={list.loading} className="cc-stack">
        <p role="status" className="cc-sr">
          {list.loading ? 'Memuat…' : list.isFiltered ? `${items.length} kreator cocok.` : ''}
        </p>
        {list.error ? (
          <RefusalAlert refusal={list.error} onRetry={list.reload} />
        ) : items.length === 0 ? (
          <EmptyState>{list.loading ? 'Memuat…' : list.isFiltered ? 'Tidak ada kreator yang cocok.' : 'Belum ada kreator.'}</EmptyState>
        ) : (
          <ul className="cc-list">
            {visible.map((kol) => (
              <li key={kol.id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <Link href={`/kol/${kol.id}`} className="cc-list-title cc-row-link">
                    {kol.name}
                  </Link>
                  {kol.platforms.map((account) => (
                    <p key={`${account.platform} ${account.handle}`} className="cc-client-contact">
                      {accountName(account)}: {followersText(account)}
                    </p>
                  ))}
                  <p className="cc-list-meta">
                    {kol.status === 'arsip' ? <span className="cc-badge cc-badge--archived">{KOL_STATUS_LABELS.arsip}</span> : null}
                    {[kol.niches.join(', '), kol.city].filter(Boolean).map((text) => (
                      <span key={text}>{text}</span>
                    ))}
                    {kol.rates?.[0] ? (
                      <span>
                        {kol.rates[0].label} {rateText(kol.rates[0])}
                      </span>
                    ) : null}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {more}
        <LimitNote reached={list.limitReached} count={items.length} />
      </div>

      <SidePanel open={isAdding} onClose={() => setIsAdding(false)} title="Tambah kreator">
        <KolForm
          today={today}
          canSeeMoney={access.money}
          onCancel={() => setIsAdding(false)}
          onSaved={({ id }) => {
            setIsAdding(false);
            router.push(`/kol/${id}`);
          }}
        />
      </SidePanel>
    </>
  );
}
