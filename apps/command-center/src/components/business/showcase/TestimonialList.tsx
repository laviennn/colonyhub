'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { UnitSlug } from '@colonyhub/content/business';
import type { ShowcaseProject, TestimonialListItem } from '@colonyhub/db';
import type { LinkTarget } from '../proposals/link-maker';
import { ReviewLinkDialog } from '../proposals/ReviewLink';
import {
  Choices,
  EmptyState,
  FilterSelect,
  LimitNote,
  optionsOf,
  RefusalAlert,
  SearchField,
  SidePanel,
  UNIT_LABELS,
  useFilteredList,
  useSteps,
  type ListData,
} from '../shared';
import { TESTIMONIAL_STATUS_BADGES, TESTIMONIAL_STATUS_LABELS } from './labels';

const FILTERS = ['q', 'status'] as const;

export function TestimonialList({
  initial,
  projects,
  startWith,
  webUrl,
  tabs,
}: {
  initial: ListData<TestimonialListItem>;
  /** Null for people who may not ask a client. */
  projects: ShowcaseProject[] | null;
  /** The project of `?project=`, for a button elsewhere. */
  startWith: string | null;
  webUrl: string;
  tabs: React.ReactNode;
}) {
  const list = useFilteredList('/api/business/testimonials', initial, FILTERS);
  const { items, filters, setFilter } = list;
  const { visible, more } = useSteps(items, 50);
  const [isAsking, setIsAsking] = useState(startWith !== null && projects !== null);
  const [asked, setAsked] = useState<{ target: LinkTarget; locale: 'id' | 'en' } | null>(null);
  return (
    <>
      <div className="cc-page-head">
        <h1>Portfolio</h1>
        {projects ? (
          <button type="button" className="cc-btn cc-btn--lime" onClick={() => setIsAsking(true)}>
            Ask for testimonial
          </button>
        ) : null}
      </div>
      {tabs}
      <div className="cc-toolbar" role="search" aria-label="Search testimonials">
        <SearchField
          label="Search testimonials"
          placeholder="Search client, project or name"
          value={filters.q}
          onChange={(value) => setFilter('q', value)}
        />
        <FilterSelect
          label="Testimonial status"
          all="All statuses"
          options={TESTIMONIAL_STATUS_LABELS}
          value={filters.status}
          onChange={(value) => setFilter('status', value)}
        />
      </div>
      <div aria-busy={list.loading} className="cc-stack">
        <p role="status" className="cc-sr">
          {list.loading ? 'Loading…' : list.isFiltered ? `Testimonials found: ${items.length}.` : ''}
        </p>
        {list.error ? (
          <RefusalAlert refusal={list.error} onRetry={list.reload} />
        ) : items.length === 0 ? (
          <EmptyState>
            {list.loading
              ? 'Loading…'
              : list.isFiltered
                ? 'No testimonials match.'
                : 'No testimonials yet. The client always writes the quote through a link.'}
          </EmptyState>
        ) : (
          <ul className="cc-list">
            {visible.map(({ id, status, quote, personName, clientName, projectName }) => (
              <li key={id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <Link href={`/portfolio/testimonials/${id}`} className="cc-list-title cc-row-link">
                    {personName ? `${personName}, ${clientName}` : clientName}
                  </Link>
                  <p className="cc-client-contact">{quote ?? projectName ?? 'No quote yet'}</p>
                  <p className="cc-list-meta">
                    <span className={`cc-badge ${TESTIMONIAL_STATUS_BADGES[status]}`}>{TESTIMONIAL_STATUS_LABELS[status]}</span>
                    {quote && projectName ? <span>{projectName}</span> : null}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {more}
        <LimitNote reached={list.limitReached} count={items.length} />
      </div>
      <SidePanel open={isAsking && projects !== null} onClose={() => setIsAsking(false)} title="Ask for testimonial">
        <AskForm
          projects={projects ?? []}
          startWith={startWith}
          onCancel={() => setIsAsking(false)}
          onNext={(project, units) => {
            setIsAsking(false);
            setAsked({
              target: { testimonial: { clientId: project.clientId, clientProjectId: project.id, units } },
              locale: project.locale,
            });
          }}
        />
      </SidePanel>
      <ReviewLinkDialog
        target={asked?.target ?? null}
        subject="testimonial"
        title="Ask for testimonial"
        submitLabel="Create link"
        webUrl={webUrl}
        locale={asked?.locale ?? 'id'}
        whatsappDigits={null}
        onClose={() => setAsked(null)}
      >
        <p>
          The client writes the quote, fills in a name and job title, and agrees to have it shown. The client can also decline. The link is valid for 30 days, and nothing is shown on the site before you publish it.
        </p>
      </ReviewLinkDialog>
    </>
  );
}

function AskForm({
  projects,
  startWith,
  onCancel,
  onNext,
}: {
  projects: ShowcaseProject[];
  startWith: string | null;
  onCancel: () => void;
  onNext: (project: ShowcaseProject, units: UnitSlug[]) => void;
}) {
  const start = projects.find(({ id }) => id === startWith) ?? null;
  const [project, setProject] = useState<ShowcaseProject | null>(start);
  const [units, setUnits] = useState<UnitSlug[]>(start?.units ?? []);
  const [errors, setErrors] = useState<{ project?: string; units?: string }>({});
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const found = {
      project: project ? undefined : 'Choose a project.',
      units: units.length > 0 ? undefined : 'Choose at least one unit.',
    };
    setErrors(found);
    if (found.project) return document.getElementById('ask-project')?.focus();
    if (found.units) return document.querySelector<HTMLInputElement>('[data-field="units"]')?.focus();
    onNext(project!, units);
  };
  return (
    <form className="cc-form" aria-label="Ask for testimonial" noValidate onSubmit={submit}>
      <div className="cc-field">
        <label htmlFor="ask-project">Client project</label>
        <select
          id="ask-project"
          className="cc-select"
          data-autofocus
          aria-required
          aria-invalid={errors.project ? true : undefined}
          aria-describedby={errors.project ? 'ask-project-error' : undefined}
          value={project?.id ?? ''}
          onChange={(event) => {
            const next = projects.find(({ id }) => id === event.target.value) ?? null;
            setProject(next);
            setUnits(next?.units ?? []);
          }}
        >
          <option value="">{projects.length > 0 ? 'Choose a project' : 'No projects yet'}</option>
          {projects.map(({ id, name, clientName }) => (
            <option key={id} value={id}>
              {name}, {clientName}
            </option>
          ))}
        </select>
        {errors.project ? (
          <p id="ask-project-error" className="cc-ss-error">
            {errors.project}
          </p>
        ) : null}
      </div>
      <Choices
        legend="Units"
        options={optionsOf(UNIT_LABELS)}
        value={units as string[]}
        onChange={(chosen) => setUnits(chosen as UnitSlug[])}
        control={{ 'data-field': 'units', 'aria-describedby': errors.units ? 'ask-units-hint ask-units-error' : 'ask-units-hint' }}
        notes={
          <>
            <p id="ask-units-hint" className="cc-ss-muted">
              The quote can be shown on the service pages of these units.
            </p>
            {errors.units ? (
              <p id="ask-units-error" className="cc-ss-error">
                {errors.units}
              </p>
            ) : null}
          </>
        }
      />
      <div className="cc-actions cc-form-actions">
        <button type="submit" className="cc-btn cc-btn--navy">
          Continue
        </button>
        <button type="button" className="cc-btn cc-btn--ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
