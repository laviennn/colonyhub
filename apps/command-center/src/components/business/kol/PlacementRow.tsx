import Link from 'next/link';
import { formatDate } from '../shared';
import { feeText, PlacementBadge } from './parts';
import type { KolAccess, PlacementView } from './types';

export function PlacementRow({
  placement,
  access,
  onEdit,
  onPay,
}: {
  placement: PlacementView;
  access: KolAccess;
  onEdit: () => void;
  onPay: () => void;
}) {
  const { kolId, kolName, deliverable, status, agreedFee, dueOn, postUrl, results } = placement;
  const ofWhom = <span className="cc-sr"> {kolName}</span>;
  return (
    <li className="cc-list-row cc-client-row">
      <div className="cc-list-main">
        <Link href={`/kol/${kolId}`} className="cc-list-title cc-row-link">
          {kolName}
        </Link>
        <p className="cc-client-contact">{deliverable}</p>
        <p className="cc-list-meta">
          <PlacementBadge status={status} />
          {access.money ? <span>{feeText(agreedFee)}</span> : null}
          {dueOn ? <span>Tayang paling lambat {formatDate(dueOn)}</span> : null}
          {postUrl ? (
            <a href={postUrl} target="_blank" rel="noreferrer" className="cc-text-link">
              Lihat konten<span className="cc-sr"> {kolName} (tab baru)</span>
            </a>
          ) : null}
        </p>
        {results.length > 0 ? (
          <ul className="cc-results" aria-label={`Hasil ${kolName}`}>
            {results.map(({ metric, value, source, recordedOn }, index) => (
              <li key={index}>
                <strong>
                  {metric}: {value}
                </strong>
                <span>
                  {source}, dicatat {formatDate(recordedOn)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="cc-actions">
        {access.pay && status === 'tayang' && agreedFee ? (
          <button type="button" className="cc-btn cc-btn--navy" onClick={onPay}>
            Bayar honor{ofWhom}
          </button>
        ) : null}
        {access.edit ? (
          <button type="button" className="cc-btn cc-btn--ghost" onClick={onEdit}>
            {status === 'tayang' || status === 'dibayar' ? 'Ubah atau isi hasil' : 'Ubah'}
            {ofWhom}
          </button>
        ) : null}
      </div>
    </li>
  );
}
