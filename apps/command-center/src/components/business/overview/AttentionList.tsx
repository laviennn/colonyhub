import Link from 'next/link';
import { ATTENTION_STATE_LABELS, ATTENTION_STATES, dueText, type AttentionItem, type IsoDate } from '@colonyhub/content/business';
import { EmptyState } from '../shared/states';
import { LongList } from './LongList';

const DUE_CLASSES = { terlambat: 'late', hari_ini: 'today', mendatang: 'later' } as const;

/**
 * What needs this person, grouped by how urgent it is. The items come sorted. The rows are not
 * prefetched: a long list would ask the server for every record at once.
 */
export function AttentionList({ items, today }: { items: AttentionItem[]; today: IsoDate }) {
  return (
    <section className="cc-card cc-stack" aria-labelledby="attention">
      <h2 id="attention" className="cc-card-title">
        Perlu ditangani
      </h2>
      {items.length === 0 ? <EmptyState>Tidak ada yang perlu ditangani hari ini.</EmptyState> : null}
      {ATTENTION_STATES.map((state) => {
        const group = items.filter((item) => item.state === state);
        if (group.length === 0) return null;
        const label = ATTENTION_STATE_LABELS[state];
        return (
          <section key={state} className="cc-stack cc-stack--tight" aria-label={label}>
            <h3 className="cc-section-title">
              {label} ({group.length})
            </h3>
            <LongList
              about={label}
              rows={group.map((item, index) => ({
                key: `${item.kind} ${item.href} ${index}`,
                row: (
                  <Link href={item.href} prefetch={false} className="cc-list-row cc-today-row">
                    <span className="cc-list-main">
                      <span className="cc-list-title">{item.title}</span>
                      {item.clientName ? <span className="cc-today-client">{item.clientName}</span> : null}
                    </span>
                    <span className={`cc-due cc-due--${DUE_CLASSES[state]}`}>{dueText(item, today)}</span>
                  </Link>
                ),
              }))}
            />
          </section>
        );
      })}
    </section>
  );
}
