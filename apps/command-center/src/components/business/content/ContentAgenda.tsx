import type { CalendarDay, IsoDate } from '@colonyhub/content/business';
import { EmptyState, formatDay } from '../shared';
import { ContentStatusBadge, placeOf } from './parts';
import type { ContentItem } from './types';

type RowsProps = { items: ContentItem[]; showClient: boolean; onOpen: (item: ContentItem) => void };

export function ContentRows({ items, showClient, onOpen }: RowsProps) {
  return (
    <ul className="cc-list">
      {items.map((item) => (
        <li key={item.id} className="cc-list-row cc-client-row">
          <div className="cc-list-main">
            <button type="button" className="cc-list-title cc-row-link cc-row-button" onClick={() => onOpen(item)}>
              {item.title}
            </button>
            <p className="cc-client-contact">
              {[placeOf(item), item.plannedTime?.replace(':', '.'), showClient && item.clientName].filter(Boolean).join(' · ')}
            </p>
            <p className="cc-list-meta">
              <ContentStatusBadge item={item} />
              {item.assigneeName ? <span>{item.assigneeName}</span> : null}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The same month as a list, only with the days that have something. */
export function ContentAgenda({
  weeks,
  today,
  ...rows
}: { weeks: CalendarDay<ContentItem>[][]; today: IsoDate } & Omit<RowsProps, 'items'>) {
  const days = weeks.flat().filter(({ items }) => items.length > 0);
  if (days.length === 0) return <EmptyState>Belum ada konten yang dijadwalkan bulan ini.</EmptyState>;
  return (
    <div className="cc-stack">
      {days.map(({ date, items }) => (
        <section key={date} className="cc-stack cc-stack--tight" aria-labelledby={`agenda-${date}`}>
          <h2 id={`agenda-${date}`} className="cc-section-title">
            {formatDay(date, today)}
            {date === today ? ', hari ini' : ''}
          </h2>
          <ContentRows items={items} {...rows} />
        </section>
      ))}
    </div>
  );
}
