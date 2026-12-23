import { plural, formatRupiah } from '@colonyhub/content/business';
import type { Money, Part } from './draft-form';

type Sums = Omit<Money, 'unreadable'> & { unreadable?: number };

/** What of the one-time total is not in an installment yet, in words. */
export function leftText({ left }: Pick<Money, 'left'>): string {
  if (left === 0) return 'Rp0, adds up';
  return left > 0 ? formatRupiah(left) : `${formatRupiah(-left)} too much`;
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
        <Total term="One-time" part={once} />
        <Total term="Per month" part={monthly} />
        <div>
          <dt>Installments left</dt>
          <dd className={money.left === 0 ? undefined : 'cc-totals-open'}>{leftText(money)}</dd>
        </div>
      </dl>
      {unreadable > 0 ? (
        <p className="cc-ss-error">{plural(unreadable, 'amount')} cannot be read and not counted yet.</p>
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
        {passthrough > 0 ? <span>including pass-through {formatRupiah(passthrough)}</span> : null}
      </dd>
    </div>
  );
}
