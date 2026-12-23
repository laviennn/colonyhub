'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { PortfolioListItem, ShowcaseProject } from '@colonyhub/db';
import {
  ChoiceField,
  EmptyState,
  FilterSelect,
  LimitNote,
  optionsOf,
  RecordFormView,
  RefusalAlert,
  SearchField,
  SelectField,
  SidePanel,
  TextField,
  useFilteredList,
  useRecordForm,
  useSteps,
  type ListData,
} from '../shared';
import { WORK_KIND_LABELS, WORK_STATUS_BADGES, WORK_STATUS_LABELS } from './labels';

const FILTERS = ['q', 'status', 'kind'] as const;

export function PortfolioList({
  initial,
  projects,
  startWith,
  tabs,
}: {
  initial: ListData<PortfolioListItem>;
  /** Null for people who may not add work. */
  projects: ShowcaseProject[] | null;
  /** The project of `?project=`, for a button elsewhere. */
  startWith: string | null;
  tabs: React.ReactNode;
}) {
  const list = useFilteredList('/api/business/portfolio', initial, FILTERS);
  const { items, filters, setFilter } = list;
  const { visible, more } = useSteps(items, 50);
  const [isAdding, setIsAdding] = useState(startWith !== null && projects !== null);
  return (
    <>
      <div className="cc-page-head">
        <h1>Portfolio</h1>
        {projects ? (
          <button type="button" className="cc-btn cc-btn--lime" onClick={() => setIsAdding(true)}>
            + Add portfolio item
          </button>
        ) : null}
      </div>
      {tabs}
      <div className="cc-toolbar" role="search" aria-label="Search portfolio">
        <SearchField label="Search portfolio" placeholder="Search title or client" value={filters.q} onChange={(value) => setFilter('q', value)} />
        <div className="cc-toolbar-filters">
          <FilterSelect
            label="Portfolio status"
            all="All statuses"
            options={WORK_STATUS_LABELS}
            value={filters.status}
            onChange={(value) => setFilter('status', value)}
          />
          <FilterSelect
            label="Kind of work"
            all="All kinds"
            options={WORK_KIND_LABELS}
            value={filters.kind}
            onChange={(value) => setFilter('kind', value)}
          />
        </div>
      </div>
      <div aria-busy={list.loading} className="cc-stack">
        <p role="status" className="cc-sr">
          {list.loading ? 'Loading…' : list.isFiltered ? `Portfolio items found: ${items.length}.` : ''}
        </p>
        {list.error ? (
          <RefusalAlert refusal={list.error} onRetry={list.reload} />
        ) : items.length === 0 ? (
          <EmptyState>
            {list.loading
              ? 'Loading…'
              : list.isFiltered
                ? 'No portfolio items match.'
                : 'No portfolio items yet. The Work page on the site appears after the first one is published.'}
          </EmptyState>
        ) : (
          <ul className="cc-list">
            {visible.map(({ id, title, kind, status, clientName, isEditable }) => (
              <li key={id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  {isEditable ? (
                    <Link href={`/portfolio/${id}`} className="cc-list-title cc-row-link">
                      {title}
                    </Link>
                  ) : (
                    <p className="cc-list-title">{title}</p>
                  )}
                  {clientName ? <p className="cc-client-contact">{clientName}</p> : null}
                  <p className="cc-list-meta">
                    <span className={`cc-badge ${WORK_STATUS_BADGES[status]}`}>{WORK_STATUS_LABELS[status]}</span>
                    <span>{WORK_KIND_LABELS[kind]}</span>
                    {isEditable ? null : <span>Old record, cannot be opened</span>}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {more}
        <LimitNote reached={list.limitReached} count={items.length} />
      </div>
      <SidePanel open={isAdding && projects !== null} onClose={() => setIsAdding(false)} title="Add portfolio item">
        <NewWork projects={projects ?? []} startWith={startWith} onCancel={() => setIsAdding(false)} />
      </SidePanel>
    </>
  );
}

function NewWork({
  projects,
  startWith,
  onCancel,
}: {
  projects: ShowcaseProject[];
  startWith: string | null;
  onCancel: () => void;
}) {
  const router = useRouter();
  const free = projects.filter(({ portfolioId }) => portfolioId === null);
  const form = useRecordForm<{ kind: string; clientProjectId: string; title: string }, { id: string }>({
    fields: { kind: { label: 'Type' }, clientProjectId: { label: 'Client project' }, title: { label: 'Title' } },
    values: { kind: 'client', clientProjectId: free.some(({ id }) => id === startWith) ? startWith! : '', title: '' },
    url: '/api/business/portfolio',
    toBody: ({ kind, clientProjectId, title }) => (kind === 'client' ? { kind, clientProjectId } : { kind, title }),
    onSaved: ({ id }) => {
      router.push(`/portfolio/${id}`);
      // Busy until the other page is there: another click would add it twice.
      return new Promise<void>(() => {});
    },
  });
  return (
    <RecordFormView form={form} label="Add portfolio item" submitLabel="Create draft" onCancel={onCancel}>
      <ChoiceField form={form} name="kind" autoFocus options={optionsOf(WORK_KIND_LABELS)} />
      {form.values.kind === 'client' ? (
        <SelectField
          form={form}
          name="clientProjectId"
          empty={free.length > 0 ? 'Choose a project' : 'Every project already has a page'}
          options={free.map(({ id, name, clientName }) => [id, `${name}, ${clientName}`] as const)}
          hint="Nothing is shown on the site before the client gives permission."
        />
      ) : (
        <TextField form={form} name="title" inputProps={{ maxLength: 120 }} hint="Shown on the site with a label that says what kind of work it is." />
      )}
    </RecordFormView>
  );
}
