'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { shiftPeriod, type Period, type ReportStatus } from '@colonyhub/content/business';
import type { ReportListItem, ShowcaseProject } from '@colonyhub/db';
import {
  EmptyState,
  FilterSelect,
  formatPeriod,
  LimitNote,
  RecordFormView,
  RefusalAlert,
  SearchField,
  SelectField,
  SidePanel,
  useFilteredList,
  useRecordForm,
  useSteps,
  type ListData,
  type WithoutTimestamps,
} from '../shared';

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = { draft: 'Draft', dibagikan: 'Dibagikan' };

export const ReportStatusBadge = ({ status }: { status: ReportStatus }) => (
  <span className={`cc-badge ${status === 'dibagikan' ? 'cc-badge--published' : ''}`}>{REPORT_STATUS_LABELS[status]}</span>
);

type Item = WithoutTimestamps<ReportListItem>;
const FILTERS = ['q', 'status'] as const;

export function ReportList({
  initial,
  projects,
  startWith,
  lastMonth,
}: {
  initial: ListData<Item>;
  /** Null for people who may not make a report. */
  projects: ShowcaseProject[] | null;
  /** The project of `?project=`, for a button elsewhere. */
  startWith: string | null;
  lastMonth: Period;
}) {
  const list = useFilteredList('/api/business/reports', initial, FILTERS);
  const { items, filters, setFilter } = list;
  const { visible, more } = useSteps(items, 50);
  const [isAdding, setIsAdding] = useState(startWith !== null && projects !== null);
  return (
    <>
      <div className="cc-page-head">
        <h1>Laporan</h1>
        {projects ? (
          <button type="button" className="cc-btn cc-btn--lime" onClick={() => setIsAdding(true)}>
            + Buat laporan
          </button>
        ) : null}
      </div>
      <div className="cc-toolbar" role="search" aria-label="Cari laporan">
        <SearchField
          label="Cari laporan"
          placeholder="Cari klien atau proyek"
          value={filters.q}
          onChange={(value) => setFilter('q', value)}
        />
        <FilterSelect
          label="Status laporan"
          all="Semua status"
          options={REPORT_STATUS_LABELS}
          value={filters.status}
          onChange={(value) => setFilter('status', value)}
        />
      </div>
      <div aria-busy={list.loading} className="cc-stack">
        <p role="status" className="cc-sr">
          {list.loading ? 'Memuat…' : list.isFiltered ? `${items.length} laporan cocok.` : ''}
        </p>
        {list.error ? (
          <RefusalAlert refusal={list.error} onRetry={list.reload} />
        ) : items.length === 0 ? (
          <EmptyState>
            {list.loading ? 'Memuat…' : list.isFiltered ? 'Tidak ada laporan yang cocok.' : 'Belum ada laporan.'}
          </EmptyState>
        ) : (
          <ul className="cc-list">
            {visible.map((item) => (
              <li key={item.id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <Link href={`/reports/${item.id}`} className="cc-list-title cc-row-link">
                    {formatPeriod(item.period)}, {item.projectName}
                  </Link>
                  <p className="cc-client-contact">{item.clientName}</p>
                  <p className="cc-list-meta">
                    <ReportStatusBadge status={item.status} />
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {more}
        <LimitNote reached={list.limitReached} count={items.length} />
      </div>
      <SidePanel open={isAdding && projects !== null} onClose={() => setIsAdding(false)} title="Buat laporan">
        <NewReport projects={projects ?? []} startWith={startWith} lastMonth={lastMonth} onCancel={() => setIsAdding(false)} />
      </SidePanel>
    </>
  );
}

function NewReport({
  projects,
  startWith,
  lastMonth,
  onCancel,
}: {
  projects: ShowcaseProject[];
  startWith: string | null;
  lastMonth: Period;
  onCancel: () => void;
}) {
  const router = useRouter();
  const form = useRecordForm<{ projectId: string; period: string }, { id: string }>({
    fields: { projectId: { label: 'Proyek' }, period: { label: 'Bulan' } },
    values: { projectId: projects.some(({ id }) => id === startWith) ? startWith! : '', period: lastMonth },
    url: '/api/business/reports',
    toBody: (values) => ({ ...values, metrics: [], result: '', cause: '', nextSteps: [] }),
    onSaved: ({ id }) => {
      router.push(`/reports/${id}`);
      // Busy until the other page is there: another click would ask for a second report.
      return new Promise<void>(() => {});
    },
  });
  if (projects.length === 0) return <p className="cc-ss-muted">Belum ada proyek. Laporan selalu dibuat untuk satu proyek.</p>;
  return (
    <RecordFormView form={form} label="Buat laporan" submitLabel="Buat draft" onCancel={onCancel}>
      <SelectField
        form={form}
        name="projectId"
        autoFocus
        empty="Pilih proyek"
        options={projects.map(({ id, name, clientName }) => [id, `${name}, ${clientName}`] as const)}
      />
      <SelectField form={form} name="period" options={monthOptions(lastMonth)} />
    </RecordFormView>
  );
}

/** The months someone can report on, with the one that is stored: a year back and this month. */
export function monthOptions(lastMonth: Period, stored?: Period): [string, string][] {
  const months = Array.from({ length: 13 }, (_, index) => shiftPeriod(lastMonth, 1 - index));
  if (stored && !months.includes(stored)) months.push(stored);
  return months.map((month) => [month, formatPeriod(month)]);
}
