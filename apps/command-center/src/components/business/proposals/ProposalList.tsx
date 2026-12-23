'use client';

import Link from 'next/link';
import {
  EmptyState,
  FilterSelect,
  LimitNote,
  RefusalAlert,
  SearchField,
  useFilteredList,
  useSteps,
  type ListData,
} from '../shared';
import { PROPOSAL_STATUS_LABELS } from './labels';
import { ProposalRow } from './parts';
import type { ProposalItem } from './types';

const ROWS_PER_STEP = 50;
const FILTERS = ['q', 'status'] as const;

export function ProposalList({ initial, canCreate }: { initial: ListData<ProposalItem>; canCreate: boolean }) {
  const list = useFilteredList('/api/business/proposals', initial, FILTERS);
  const { items, filters, setFilter } = list;
  const { visible, more } = useSteps(items, ROWS_PER_STEP);
  return (
    <>
      <div className="cc-page-head">
        <h1>Proposals</h1>
        {canCreate ? (
          <Link href="/proposals/new" className="cc-btn cc-btn--lime">
            + New proposal
          </Link>
        ) : null}
      </div>
      <div className="cc-toolbar" role="search" aria-label="Search proposals">
        <SearchField
          label="Search proposals"
          placeholder="Search title, number, client"
          value={filters.q}
          onChange={(value) => setFilter('q', value)}
        />
        <FilterSelect
          label="Proposal status"
          all="All statuses"
          options={PROPOSAL_STATUS_LABELS}
          value={filters.status}
          onChange={(value) => setFilter('status', value)}
        />
      </div>
      <div aria-busy={list.loading} className="cc-stack">
        <p role="status" className="cc-sr">
          {list.loading ? 'Loading…' : list.isFiltered ? `Proposals found: ${items.length}.` : ''}
        </p>
        {list.error ? (
          <RefusalAlert refusal={list.error} onRetry={list.reload} />
        ) : items.length === 0 ? (
          <EmptyState>
            {list.loading ? 'Loading…' : list.isFiltered ? 'No proposals match.' : 'No proposals yet.'}
          </EmptyState>
        ) : (
          <ul className="cc-list">
            {visible.map((item) => (
              <ProposalRow key={item.id} item={item} showClient />
            ))}
          </ul>
        )}
        {more}
        <LimitNote reached={list.limitReached} count={items.length} />
      </div>
    </>
  );
}
