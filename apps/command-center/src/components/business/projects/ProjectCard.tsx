import Link from 'next/link';
import type { ProjectCard as Card } from '@colonyhub/content/business';
import { MODEL_LABELS } from '../proposals/labels';
import { formatDate, formatPeriod, UNIT_LABELS } from '../shared';
import { STAGE_LABELS } from './labels';
import { Due, ProjectStatusBadge } from './parts';

/** One project of a client. The work itself is inside, not on the board. */
export function ProjectCard({
  card,
  today,
  onMove,
  onDrag,
}: {
  card: Card;
  today: string;
  /** Without it the card cannot be moved. */
  onMove?: (card: Card) => void;
  onDrag?: (card: Card | null) => void;
}) {
  const { deliverables, latestPeriod, model, units } = card;
  const isOver = card.closedOn !== null;
  const about = latestPeriod ? formatPeriod(latestPeriod) : units.map((unit) => UNIT_LABELS[unit]).join(', ');
  return (
    <li
      className="cc-lead-card"
      draggable={onDrag !== undefined}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        onDrag?.(card);
      }}
      onDragEnd={() => onDrag?.(null)}
    >
      <p className="cc-lead-meta">{card.clientName}</p>
      <h3 className="cc-lead-name">
        {/* Its own drag would take the place of that of the card. */}
        <Link href={`/projects/${card.id}`} draggable={false} className="cc-row-link">
          {card.name}
        </Link>
      </h3>
      <p>
        {MODEL_LABELS[model]} · {about}
      </p>
      <p className="cc-lead-meta">
        {deliverables.total > 0 ? `${deliverables.done}/${deliverables.total} deliverable` : 'Belum ada deliverable'}
        {card.leadMemberName ? ` · ${card.leadMemberName}` : ''}
      </p>
      {card.status === 'berjalan' ? null : (
        <p>
          <ProjectStatusBadge status={card.status} />
        </p>
      )}
      <div className="cc-lead-foot">
        {isOver ? (
          <span className="cc-lead-meta">Ditutup {formatDate(card.closedOn!)}</span>
        ) : (
          <Due date={card.dueOn} today={today} empty="Tanpa tenggat" />
        )}
        {onMove ? (
          <button
            type="button"
            className="cc-btn cc-btn--ghost cc-btn--sm"
            data-move={card.id}
            aria-haspopup="dialog"
            onClick={() => onMove(card)}
          >
            Pindahkan
            <span className="cc-sr">
              {' '}
              {card.name}, sekarang di {STAGE_LABELS[card.stage]}
            </span>
          </button>
        ) : null}
      </div>
    </li>
  );
}
