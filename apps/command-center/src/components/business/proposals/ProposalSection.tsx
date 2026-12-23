import Link from 'next/link';
import { EmptyState } from '../shared';
import { ProposalRow } from './parts';
import type { ProposalItem } from './types';

/** The proposals of one client, on the page of that client. */
export function ProposalSection({
  clientId,
  items,
  canCreate,
}: {
  clientId: string;
  items: ProposalItem[];
  canCreate: boolean;
}) {
  return (
    <section className="cc-card cc-stack" aria-labelledby="client-proposals">
      <div className="cc-section-head">
        <h2 id="client-proposals" className="cc-card-title">
          Proposal
        </h2>
        {canCreate ? (
          <Link href={`/proposals/new?klien=${clientId}`} className="cc-btn cc-btn--ghost">
            + Buat proposal
          </Link>
        ) : null}
      </div>
      {items.length === 0 ? (
        <EmptyState>Belum ada proposal.</EmptyState>
      ) : (
        <ul className="cc-list">
          {items.map((item) => (
            <ProposalRow key={item.id} item={item} showClient={false} />
          ))}
        </ul>
      )}
    </section>
  );
}
