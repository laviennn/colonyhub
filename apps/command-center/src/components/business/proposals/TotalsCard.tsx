import { formatRupiah } from '@colonyhub/content/business';
import type { Money, Part } from './draft-form';

type Sums = Omit<Money, 'unreadable'> & { unreadable?: number };

/** What of the one-time total is not in an installment yet, in words. */
export function leftText({ left }: Pick<Money, 'left'>): string {
  if (left === 0) return 'Rp0, sudah pas';
  return left > 0 ? formatRupiah(left) : `Kelebihan ${formatRupiah(-left)}`;
}

/** The totals of a proposal, exact at any moment while someone types. */
export function TotalsCard({ money }: { money: Sums }) {
  const { once, monthly, unreadable = 0 } = money;
  return (
    <section className="cc-card cc-totals" aria-labelledby="proposal-totals">
      <h2 id="proposal-totals" className="cc-card-title">
        Total
      </h2>
      <dl>
        <Total term="Sekali bayar" part={once} />
        <Total term="Per bulan" part={monthly} />
        <div>
          <dt>Sisa termin</dt>
          <dd className={money.left === 0 ? undefined : 'cc-totals-open'}>{leftText(money)}</dd>
        </div>
      </dl>
      {unreadable > 0 ? (
        <p className="cc-ss-error">{unreadable} nominal tidak terbaca, jadi belum ikut dihitung.</p>
      ) : null}
    </section>
  );
}

function Total({ term, part: { total, passthrough } }: { term: string; part: Part }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>
        <strong>{formatRupiah(total)}</strong>
        {passthrough > 0 ? <span>termasuk titipan {formatRupiah(passthrough)}</span> : null}
      </dd>
    </div>
  );
}
