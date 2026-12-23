import Link from 'next/link';
import { formatRupiah, type ProposalStatus } from '@colonyhub/content/business';
import { formatDate } from '../shared';
import { MODEL_LABELS, PROPOSAL_STATUS_LABELS } from './labels';
import type { ProposalItem } from './types';

const STATUS_BADGES: Record<ProposalStatus, string> = {
  draft: '',
  terkirim: 'cc-badge--contacted',
  disetujui: 'cc-badge--published',
  ditolak: 'cc-badge--closed',
  revisi: 'cc-badge--new',
  kedaluwarsa: 'cc-badge--archived',
  dibatalkan: 'cc-badge--closed',
};

export const ProposalStatusBadge = ({ status }: { status: ProposalStatus }) => (
  <span className={`cc-badge ${STATUS_BADGES[status]}`}>{PROPOSAL_STATUS_LABELS[status]}</span>
);

export function ProposalRow({ item, showClient }: { item: ProposalItem; showClient: boolean }) {
  const { onceTotal, monthlyTotal } = item;
  return (
    <li className="cc-list-row cc-client-row">
      <div className="cc-list-main">
        <Link href={`/proposals/${item.id}`} className="cc-list-title cc-row-link">
          {item.title}
        </Link>
        {showClient ? <p className="cc-client-contact">{item.clientName}</p> : null}
        <p className="cc-list-meta">
          <ProposalStatusBadge status={item.status} />
          <span>{item.number ?? 'No number yet'}</span>
          <span>Model {MODEL_LABELS[item.model]}</span>
          {item.validUntil ? <span>Valid until {formatDate(item.validUntil)}</span> : null}
        </p>
      </div>
      <p className="cc-proposal-sum">
        <span>{formatRupiah(onceTotal)}</span>
        {monthlyTotal > 0 ? <span>+ {formatRupiah(monthlyTotal)} per month</span> : null}
      </p>
    </li>
  );
}
