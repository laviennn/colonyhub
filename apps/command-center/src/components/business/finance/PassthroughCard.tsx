import Link from 'next/link';
import { formatRupiah } from '@colonyhub/content/business';
import type { FinanceSummary } from '@colonyhub/db';
import { listHref, type FinanceParams } from './params';

/** Money of clients that colonyhub passes on. It is never part of the other figures. */
export function PassthroughCard({
  passthrough: { balance, clients },
  params,
}: {
  passthrough: NonNullable<FinanceSummary['passthrough']>;
  params: FinanceParams;
}) {
  return (
    <section className="cc-card cc-stack cc-stack--tight" aria-labelledby="finance-passthrough">
      <div className="cc-section-head">
        <h2 id="finance-passthrough" className="cc-card-title">
          Dana titipan
        </h2>
        <p>
          Saldo <strong className="cc-fin-number">{formatRupiah(balance)}</strong>
        </p>
      </div>
      {clients.length > 0 ? (
        <ul className="cc-price-rows">
          {clients.map((client) => (
            <li key={client.clientId}>
              <Link
                href={listHref(params, 'pengeluaran', { dana: 'titipan', klien: client.clientId, waktu: 'semua' })}
                className="cc-text-link"
              >
                {client.clientName}
              </Link>
              <span>
                {client.balance < 0 ? 'ditalangi ' : ''}
                {formatRupiah(client.balance)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="cc-ss-muted">Uang klien yang diteruskan, misalnya untuk iklan. Tidak masuk Pemasukan atau Pengeluaran.</p>
    </section>
  );
}
