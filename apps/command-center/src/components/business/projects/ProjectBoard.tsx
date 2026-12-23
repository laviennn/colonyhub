'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { PROJECT_STAGES, projectCardOrder, type ProjectCard as Card, type ProjectStage } from '@colonyhub/content/business';
import type { ProjectRecord } from '@colonyhub/db';
import {
  EmptyState,
  FilterSelect,
  isVisible,
  LimitNote,
  mayMoveFocus,
  RefusalAlert,
  SearchField,
  SidePanel,
  UNIT_LABELS,
  useFilteredList,
  useMutation,
  useNotice,
  useSteps,
  type ListData,
  type Refusal,
} from '../shared';
import { STAGE_LABELS } from './labels';
import { MoveDialog } from './MoveDialog';
import { ProjectCard } from './ProjectCard';
import { NewProjectForm } from './ProjectForms';
import type { Assignee, ProjectAccess } from './types';

const CARDS_PER_STEP = 20;
const FILTERS = ['q', 'unit', 'leadMemberId', 'show'] as const;

/** A move that is shown before the list has caught up. It ends once the card has another revision. */
type Move = { stage: ProjectStage; from: number; revision: number };

/**
 * One column per stage; in a narrow place one stage at a time, with buttons that show the counts. The
 * filter Selesai shows finished and cancelled projects as a list instead.
 */
export function ProjectBoard({
  initial,
  assignees,
  today,
  access,
}: {
  initial: ListData<Card>;
  assignees: Assignee[];
  today: string;
  access: ProjectAccess;
}) {
  const list = useFilteredList('/api/business/projects', initial, FILTERS);
  const { filters, setFilter } = list;
  const [moves, setMoves] = useState<Record<string, Move>>({});
  const items = list.items
    .map((card) => {
      const move = moves[card.id];
      return move?.from === card.revision ? { ...card, stage: move.stage, revision: move.revision } : card;
    })
    .sort(list.shown.show === 'berakhir' ? () => 0 : projectCardOrder);
  const inStage = (stage: ProjectStage) => items.filter((card) => card.stage === stage);

  const [stage, setStage] = useState<ProjectStage>(
    () => PROJECT_STAGES.find((option) => initial.items.some((card) => card.stage === option)) ?? 'discover',
  );
  const [isAdding, setIsAdding] = useState(false);
  const [moving, setMoving] = useState<Card | null>(null);
  const [dragged, setDragged] = useState<Card | null>(null);
  const [failed, setFailed] = useState<{ name: string; refusal: Refusal } | null>(null);
  const { busy, send } = useMutation();
  const notify = useNotice();
  const router = useRouter();

  const board = useRef<HTMLDivElement>(null);
  const moved = useRef<string | null>(null);
  // Follow a moved card to its new place, and back when the server refused, so the next key press goes on there.
  useEffect(() => {
    const id = moved.current;
    if (id === null) return;
    moved.current = null;
    // The dialog closes in the same moment, so the focus can still be on its button.
    if (!mayMoveFocus(`[data-move="${id}"], .cc-panel[inert]`)) return;
    const find = (selector: string) => board.current?.querySelector<HTMLElement>(selector);
    [find(`[data-move="${id}"]`), find('[data-stage-tab][aria-pressed="true"]')].find(isVisible)?.focus();
  }, [moves]);

  const move = async (card: Card, to: ProjectStage) => {
    setMoving(null);
    setDragged(null);
    if (to === card.stage) return;
    if (busy) return notify('Tunggu sebentar, pemindahan sebelumnya masih disimpan.');
    setFailed(null);
    // The revision of the list, which can be behind that of the card after an earlier move.
    const from = list.items.find(({ id }) => id === card.id)?.revision ?? card.revision;
    const before = moves[card.id];
    moved.current = card.id;
    setMoves((all) => ({ ...all, [card.id]: { stage: to, from, revision: card.revision } }));
    const answer = await send<Pick<ProjectRecord, 'revision'>>({
      method: 'PATCH',
      url: `/api/business/projects/${card.id}`,
      body: { expectedRevision: card.revision, patch: { stage: to } },
    });
    if (answer?.ok) {
      const { revision } = answer.value;
      setMoves((all) => ({ ...all, [card.id]: { stage: to, from, revision } }));
      return notify(`${card.name} dipindahkan ke ${STAGE_LABELS[to]}.`);
    }
    moved.current = card.id;
    setMoves((all) => {
      const others = { ...all };
      delete others[card.id];
      return before ? { ...others, [card.id]: before } : others;
    });
    if (answer) setFailed({ name: card.name, refusal: answer });
  };

  const showsOver = list.shown.show === 'berakhir';
  return (
    <>
      <div className="cc-page-head">
        <h1>Proyek</h1>
        {access.create ? (
          <button type="button" className="cc-btn cc-btn--lime" onClick={() => setIsAdding(true)}>
            + Buat proyek
          </button>
        ) : null}
      </div>
      <div className="cc-toolbar" role="search" aria-label="Cari dan saring proyek">
        <SearchField
          label="Cari proyek"
          placeholder="Cari proyek atau klien"
          value={filters.q}
          onChange={(value) => setFilter('q', value)}
        />
        <div className="cc-toolbar-filters cc-toolbar-filters--long">
          <FilterSelect
            label="Unit"
            all="Semua unit"
            options={UNIT_LABELS}
            value={filters.unit}
            onChange={(value) => setFilter('unit', value)}
          />
          <FilterSelect
            label="Penanggung jawab"
            all="Semua penanggung jawab"
            options={Object.fromEntries(assignees.map(({ id, name }) => [id, name]))}
            value={filters.leadMemberId}
            onChange={(value) => setFilter('leadMemberId', value)}
          />
          <button
            type="button"
            className="cc-pill"
            aria-pressed={filters.show === 'berakhir'}
            onClick={() => setFilter('show', filters.show === 'berakhir' ? '' : 'berakhir')}
          >
            Selesai
          </button>
        </div>
      </div>

      <div ref={board} className="cc-board cc-board--projects" aria-busy={list.loading}>
        <p role="status" className="cc-sr">
          {list.loading ? 'Memuat…' : list.isFiltered ? `${items.length} proyek cocok.` : ''}
        </p>
        {failed ? (
          <RefusalAlert
            refusal={{ ...failed.refusal, message: `${failed.name} kembali ke tahap semula. ${failed.refusal.message}` }}
          />
        ) : null}
        {list.error ? (
          <RefusalAlert refusal={list.error} onRetry={list.reload} />
        ) : items.length === 0 ? (
          <EmptyState
            action={
              list.isFiltered ? (
                <button type="button" className="cc-btn cc-btn--ghost" onClick={list.clearFilters}>
                  Hapus filter
                </button>
              ) : null
            }
          >
            {list.loading
              ? 'Memuat…'
              : showsOver
                ? 'Belum ada proyek yang selesai atau dibatalkan.'
                : list.isFiltered
                  ? 'Tidak ada proyek yang cocok.'
                  : 'Belum ada proyek. Proyek dibuat sendiri saat klien menyetujui proposal.'}
          </EmptyState>
        ) : showsOver ? (
          <ClosedProjects cards={items} today={today} />
        ) : (
          <>
            <div role="group" aria-label="Tahap proyek" className="cc-board-tabs">
              {PROJECT_STAGES.map((option) => (
                <button
                  key={option}
                  type="button"
                  className="cc-pill"
                  data-stage-tab
                  aria-pressed={option === stage}
                  onClick={() => setStage(option)}
                >
                  {STAGE_LABELS[option]} ({inStage(option).length})
                </button>
              ))}
            </div>
            <div className="cc-board-columns">
              {PROJECT_STAGES.map((option) => (
                <StageColumn
                  key={option}
                  stage={option}
                  cards={inStage(option)}
                  isCurrent={option === stage}
                  today={today}
                  isTarget={dragged !== null && dragged.stage !== option}
                  onDrop={() => (dragged ? void move(dragged, option) : undefined)}
                  onDrag={access.edit ? setDragged : undefined}
                  onMove={access.edit ? setMoving : undefined}
                />
              ))}
            </div>
          </>
        )}
        <LimitNote reached={list.limitReached} count={items.length} />
      </div>

      <MoveDialog project={moving} onClose={() => setMoving(null)} onMove={(to) => (moving ? void move(moving, to) : undefined)} />
      <SidePanel open={isAdding} onClose={() => setIsAdding(false)} title="Buat proyek">
        <NewProjectForm
          assignees={assignees}
          onCancel={() => setIsAdding(false)}
          onSaved={(id) => router.push(`/projects/${id}`)}
        />
      </SidePanel>
    </>
  );
}

function ClosedProjects({ cards, today }: { cards: Card[]; today: string }) {
  const { visible, more } = useSteps(cards, CARDS_PER_STEP);
  return (
    <>
      <ul className="cc-cards cc-cards--wide" aria-label="Proyek yang selesai atau dibatalkan">
        {visible.map((card) => (
          <ProjectCard key={card.id} card={card} today={today} />
        ))}
      </ul>
      {more}
    </>
  );
}

function StageColumn({
  stage,
  cards,
  isCurrent,
  today,
  isTarget,
  onDrop,
  onDrag,
  onMove,
}: {
  stage: ProjectStage;
  cards: Card[];
  /** The one that shows when there is room for one column only. */
  isCurrent: boolean;
  today: string;
  /** Whether the dragged card may go here. */
  isTarget: boolean;
  onDrop: () => void;
  onDrag?: (card: Card | null) => void;
  onMove?: (card: Card) => void;
}) {
  const { visible, more } = useSteps(cards, CARDS_PER_STEP);
  const titleId = `project-stage-${stage}`;
  return (
    <section
      aria-labelledby={titleId}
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
        {STAGE_LABELS[stage]} ({cards.length})
      </h2>
      {cards.length === 0 ? <p className="cc-ss-muted">Tidak ada proyek di tahap ini.</p> : null}
      <ul className="cc-cards">
        {visible.map((card) => (
          <ProjectCard key={card.id} card={card} today={today} onMove={onMove} onDrag={onDrag} />
        ))}
      </ul>
      {more}
    </section>
  );
}
