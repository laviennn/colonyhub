'use client';

import { useEffect, useRef, useState } from 'react';
import { canMoveLead, isClosedLeadStage, LEAD_STAGES, OPEN_LEAD_STAGES, type LeadStage } from '@colonyhub/content/business';
import type { Person } from '@colonyhub/db';
import {
  EmptyState,
  FilterSelect,
  isVisible,
  LimitNote,
  mayMoveFocus,
  RefusalAlert,
  SearchField,
  SidePanel,
  SOURCE_LABELS,
  UNIT_LABELS,
  useFilteredList,
  useMutation,
  useNotice,
  useSteps,
  type ListData,
  type Refusal,
} from '../shared';
import { ClientTabs } from './ClientsHead';
import { LEAD_STAGE_LABELS } from './labels';
import { LeadDetail } from './LeadDetail';
import { MoveLeadForm } from './LeadForms';
import { FollowUp } from './parts';
import type { ClientAccess, LeadItem, SavedLead } from './types';

const CARDS_PER_STEP = 20;
const FILTERS = ['q', 'source', 'unit'] as const;
const CLOSED_STAGES = LEAD_STAGES.filter(isClosedLeadStage);

/**
 * One column per open stage; in a narrow place one stage at a time, with buttons that show the counts.
 * Won and lost leads fold out below.
 */
export function LeadBoard({
  initial,
  people,
  today,
  access,
  openedId,
}: {
  initial: ListData<LeadItem>;
  people: Person[];
  today: string;
  access: ClientAccess;
  /** The lead whose panel is open at the start, for a link to it from another page. */
  openedId?: string;
}) {
  const list = useFilteredList('/api/business/leads', initial, FILTERS);
  const { items, filters, setFilter } = list;
  const inStage = (stage: LeadStage) => items.filter((lead) => lead.stage === stage);

  const [stage, setStage] = useState<LeadStage>(
    () => OPEN_LEAD_STAGES.find((open) => initial.items.some((lead) => lead.stage === open)) ?? 'baru',
  );
  const [showClosed, setShowClosed] = useState(false);
  const [opened, setOpened] = useState<LeadItem | null>(null);
  // After the first render, because a panel is not part of what the server sends.
  useEffect(() => {
    if (openedId) setOpened(initial.items.find(({ id }) => id === openedId) ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the address names another lead
  }, [openedId]);
  const [moving, setMoving] = useState<LeadItem | null>(null);
  const [dragged, setDragged] = useState<LeadItem | null>(null);
  const [dropRefusal, setDropRefusal] = useState<Refusal | null>(null);
  const { send } = useMutation();
  const notify = useNotice();

  const board = useRef<HTMLDivElement>(null);
  const moved = useRef<{ id: string; stage: LeadStage } | null>(null);
  // Follow a moved card to its new place, so the next key press goes on from there.
  useEffect(() => {
    const target = moved.current;
    if (!target || !items.some(({ id, stage: now }) => id === target.id && now === target.stage)) return;
    moved.current = null;
    if (!mayMoveFocus(`[data-move="${target.id}"]`)) return;
    const find = (selector: string) => board.current?.querySelector<HTMLElement>(selector);
    [
      find(`[data-move="${target.id}"]`),
      find(`[data-stage="${target.stage}"]`),
      find('[data-stage-tab][aria-pressed="true"]'),
      find('[data-closed]'),
    ]
      .find(isVisible)
      ?.focus();
  }, [items]);

  const finishMove = (lead: LeadItem, to: LeadStage) => {
    setDropRefusal(null);
    moved.current = { id: lead.id, stage: to };
    setMoving(null);
    notify(`${lead.clientName} dipindahkan ke ${LEAD_STAGE_LABELS[to]}.`);
  };

  const drop = async (to: LeadStage) => {
    const lead = dragged;
    setDragged(null);
    if (!lead || !canMoveLead(lead.stage, to)) return;
    const answer = await send<SavedLead>({
      method: 'PATCH',
      url: `/api/business/leads/${lead.id}`,
      body: { expectedRevision: lead.revision, patch: { stage: to } },
    });
    if (!answer) return;
    if (answer.ok) return finishMove(lead, to);
    setDropRefusal(answer);
  };

  const column = (columnStage: LeadStage) => (
    <StageColumn
      key={columnStage}
      stage={columnStage}
      leads={inStage(columnStage)}
      isCurrent={columnStage === stage}
      today={today}
      canEdit={access.edit}
      isTarget={dragged !== null && canMoveLead(dragged.stage, columnStage) && columnStage !== 'kalah'}
      onDrop={() => void drop(columnStage)}
      onDrag={setDragged}
      onOpen={setOpened}
      onMove={setMoving}
    />
  );

  return (
    <>
      <div className="cc-toolbar">
        <ClientTabs current="prospek" />
        <div className="cc-toolbar-filters" role="search" aria-label="Cari dan saring prospek">
          <SearchField
            label="Cari prospek"
            placeholder="Cari nama, kontak, kebutuhan"
            value={filters.q}
            onChange={(value) => setFilter('q', value)}
          />
          <FilterSelect
            label="Sumber"
            all="Semua sumber"
            options={SOURCE_LABELS}
            value={filters.source}
            onChange={(value) => setFilter('source', value)}
          />
          <FilterSelect
            label="Unit"
            all="Semua unit"
            options={UNIT_LABELS}
            value={filters.unit}
            onChange={(value) => setFilter('unit', value)}
          />
        </div>
      </div>

      <div ref={board} className="cc-board" aria-busy={list.loading}>
        <p role="status" className="cc-sr">
          {list.loading ? 'Memuat…' : list.isFiltered ? `${items.length} prospek cocok.` : ''}
        </p>
        {dropRefusal ? <RefusalAlert refusal={dropRefusal} /> : null}
        {list.error ? (
          <RefusalAlert refusal={list.error} onRetry={list.reload} />
        ) : items.length === 0 ? (
          list.isFiltered ? (
            <EmptyState
              action={
                <button type="button" className="cc-btn cc-btn--ghost" onClick={list.clearFilters}>
                  Hapus filter
                </button>
              }
            >
              {list.loading ? 'Memuat…' : 'Tidak ada prospek yang cocok dengan pencarian ini.'}
            </EmptyState>
          ) : (
            <EmptyState>
              Belum ada prospek. Catat orang yang menghubungi lewat WhatsApp atau email, supaya tindak lanjutnya tidak
              terlewat.
            </EmptyState>
          )
        ) : (
          <>
            <div role="group" aria-label="Tahap prospek" className="cc-board-tabs">
              {LEAD_STAGES.map((option) => (
                <button
                  key={option}
                  type="button"
                  className="cc-pill"
                  data-stage-tab
                  aria-pressed={option === stage}
                  onClick={() => setStage(option)}
                >
                  {LEAD_STAGE_LABELS[option]} ({inStage(option).length})
                </button>
              ))}
            </div>
            <div className="cc-board-columns">{OPEN_LEAD_STAGES.map(column)}</div>
            <button
              type="button"
              className="cc-btn cc-btn--ghost cc-board-closed-button"
              data-closed
              aria-expanded={showClosed}
              aria-controls="closed-leads"
              onClick={() => setShowClosed(!showClosed)}
            >
              {showClosed ? 'Sembunyikan' : 'Tampilkan'} yang sudah ditutup (
              {CLOSED_STAGES.map((closed) => `${LEAD_STAGE_LABELS[closed]} ${inStage(closed).length}`).join(', ')})
            </button>
            <div id="closed-leads" className={`cc-board-columns cc-board-closed${showClosed ? ' is-open' : ''}`}>
              {CLOSED_STAGES.map(column)}
            </div>
            <LimitNote reached={list.limitReached} count={items.length} />
          </>
        )}
      </div>

      <SidePanel open={opened !== null} onClose={() => setOpened(null)} title={opened?.clientName ?? 'Prospek'}>
        {opened ? (
          <LeadDetail key={opened.id} leadId={opened.id} people={people} today={today} access={access} linkToClient />
        ) : null}
      </SidePanel>
      <SidePanel
        open={moving !== null}
        onClose={() => setMoving(null)}
        title={`Pindahkan ${moving?.clientName ?? 'prospek'}`}
        variant="dialog"
      >
        {moving ? (
          <MoveLeadForm
            key={moving.id}
            lead={moving}
            onCancel={() => setMoving(null)}
            onSaved={({ stage: to }) => finishMove(moving, to)}
          />
        ) : null}
      </SidePanel>
    </>
  );
}

function StageColumn({
  stage,
  leads,
  isCurrent,
  today,
  canEdit,
  isTarget,
  onDrop,
  onDrag,
  onOpen,
  onMove,
}: {
  stage: LeadStage;
  leads: LeadItem[];
  /** The one that shows when there is room for one column only. */
  isCurrent: boolean;
  today: string;
  canEdit: boolean;
  /** Whether the dragged card may go here. */
  isTarget: boolean;
  onDrop: () => void;
  onDrag: (lead: LeadItem | null) => void;
  onOpen: (lead: LeadItem) => void;
  onMove: (lead: LeadItem) => void;
}) {
  const { visible, more } = useSteps(leads, CARDS_PER_STEP);
  const titleId = `lead-stage-${stage}`;
  return (
    <section
      aria-labelledby={titleId}
      data-stage={stage}
      tabIndex={-1}
      className={`cc-column${isCurrent ? ' is-current' : ''}${isTarget ? ' is-target' : ''}`}
      onDragOver={(event) => {
        if (isTarget) event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
    >
      <h2 id={titleId} className="cc-column-title">
        {LEAD_STAGE_LABELS[stage]} ({leads.length})
      </h2>
      {leads.length === 0 ? <p className="cc-ss-muted">Tidak ada prospek di tahap ini.</p> : null}
      <ul className="cc-cards">
        {visible.map((lead) => (
          <li
            key={lead.id}
            className="cc-lead-card"
            draggable={canEdit}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'move';
              onDrag(lead);
            }}
            onDragEnd={() => onDrag(null)}
          >
            <h3 className="cc-lead-name">
              <button type="button" aria-haspopup="dialog" onClick={() => onOpen(lead)}>
                {lead.clientName}
              </button>
            </h3>
            <p className="cc-lead-need">{lead.title}</p>
            <p className="cc-lead-meta">
              {[SOURCE_LABELS[lead.source], lead.units.map((unit) => UNIT_LABELS[unit]).join(', ')]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {lead.lostReason ? <p className="cc-lead-meta">Alasan: {lead.lostReason}</p> : null}
            <div className="cc-lead-foot">
              {isClosedLeadStage(lead.stage) ? null : <FollowUp date={lead.nextActionOn} today={today} />}
              {canEdit ? (
                <button
                  type="button"
                  className="cc-btn cc-btn--ghost cc-btn--sm"
                  data-move={lead.id}
                  aria-haspopup="dialog"
                  onClick={() => onMove(lead)}
                >
                  Pindahkan<span className="cc-sr"> {lead.clientName}</span>
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {more}
    </section>
  );
}
