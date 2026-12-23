'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatRupiah } from '@colonyhub/content/business';
import { dueState, EmptyState, FilterSelect, formatDate, formatPeriod, LimitNote, SOURCE_LABELS, UNIT_LABELS, useSteps, type ListData } from '../shared';
import { INVOICE_KIND_LABELS, INVOICE_STATE_LABELS } from './labels';
import { listHref, type FinanceParams } from './params';
import { InvoiceBadge } from './parts';
import type { InvoiceItem } from './types';

const ROWS_PER_STEP = 25;

/** What the list answers, when a figure of the month led here. */
function originOf({ dari, bulan, unit, model, asal, klien, proyek }: FinanceParams, items: InvoiceItem[]): string | null {
  const part = [
    unit && `unit ${UNIT_LABELS[unit]}`,
    model && (model === 'tanpa-model' ? 'tanpa model' : `model ${model}`),
    asal && `asal ${SOURCE_LABELS[asal]}`,
    klien && `klien ${items[0]?.clientName ?? 'ini'}`,
    proyek && `proyek ${items[0]?.projectName ?? 'ini'}`,
  ]
    .filter(Boolean)
    .join(', ');
  if (dari === 'pemasukan') return `Yang membentuk Pemasukan ${formatPeriod(bulan)}${part && `, ${part}`}.`;
  if (dari === 'belum-dibayar') return `Yang belum dibayar per akhir ${formatPeriod(bulan)}${part && `, ${part}`}.`;
  return part ? `Hanya ${part}.` : null;
}

export function InvoiceList({
  list: { items, limitReached },
  params,
  today,
}: {
  list: ListData<InvoiceItem>;
  params: FinanceParams;
  today: string;
}) {
  const router = useRouter();
  const { visible, more } = useSteps(items, ROWS_PER_STEP);
  const origin = originOf(params, items);
  return (
    <>
      {origin ? (
        <p className="cc-fin-origin">
          {origin}{' '}
          <Link href={listHref(params, 'invoice')} className="cc-text-link">
            Tampilkan semua invoice
          </Link>
        </p>
      ) : (
        <div className="cc-fin-filters">
          <FilterSelect
            label="Status invoice"
            all="Semua status"
            options={INVOICE_STATE_LABELS}
            value={params.status ?? ''}
            onChange={(status) =>
              router.push(listHref(params, 'invoice', { status: (status || undefined) as FinanceParams['status'] }), {
                scroll: false,
              })
            }
          />
        </div>
      )}
      {items.length === 0 ? (
        <EmptyState>{origin || params.status ? 'Tidak ada invoice yang cocok.' : 'Belum ada invoice.'}</EmptyState>
      ) : (
        <ul className="cc-list">
          {visible.map((item) => (
            <InvoiceRow key={item.id} item={item} today={today} showClient />
          ))}
        </ul>
      )}
      {more}
      <LimitNote reached={limitReached} count={items.length} />
    </>
  );
}

export function InvoiceRow({ item, today, showClient }: { item: InvoiceItem; today: string; showClient: boolean }) {
  const { counted, total, remaining, dueOn, state } = item;
  const isPartlyPaid = remaining > 0 && remaining < total;
  return (
    <li className="cc-list-row cc-client-row">
      <div className="cc-list-main">
        <Link href={`/finance/invoices/${item.id}`} className="cc-list-title cc-row-link">
          {item.number ?? 'Draft invoice'}
          <span className="cc-sr"> {item.clientName}</span>
        </Link>
        {showClient || item.projectName ? (
          <p className="cc-client-contact">
            {[showClient && item.clientName, item.projectName].filter(Boolean).join(', ')}
          </p>
        ) : null}
        <p className="cc-list-meta">
          <InvoiceBadge state={state} />
          {item.kind === 'lainnya' ? null : (
            <span>
              {INVOICE_KIND_LABELS[item.kind]}
              {item.retainerPeriod ? ` ${formatPeriod(item.retainerPeriod)}` : ''}
            </span>
          )}
          {dueOn && remaining > 0 ? (
            <span>{state === 'terlambat' ? `${dueState(dueOn, today).text}, jatuh tempo ${formatDate(dueOn)}` : `Jatuh tempo ${formatDate(dueOn)}`}</span>
          ) : item.issueOn ? (
            <span>Terbit {formatDate(item.issueOn)}</span>
          ) : null}
        </p>
      </div>
      <p className="cc-proposal-sum">
        <span>{formatRupiah(counted ?? total)}</span>
        {counted !== null && counted !== total ? <span>dari total {formatRupiah(total)}</span> : null}
        {counted === null && isPartlyPaid ? <span>sisa {formatRupiah(remaining)}</span> : null}
      </p>
    </li>
  );
}

/** The invoices of one client, on the page of that client. Only for people with `finance:view`. */
export function InvoiceSection({
  clientId,
  items,
  today,
  canCreate,
}: {
  clientId: string;
  items: InvoiceItem[];
  today: string;
  canCreate: boolean;
}) {
  const { visible, more } = useSteps(items, 10);
  return (
    <section className="cc-card cc-stack" aria-labelledby="client-invoices">
      <div className="cc-section-head">
        <h2 id="client-invoices" className="cc-card-title">
          Invoice
        </h2>
        {canCreate ? (
          <Link href={`/finance/invoices/new?klien=${clientId}`} className="cc-btn cc-btn--ghost">
            + Buat invoice
          </Link>
        ) : null}
      </div>
      {items.length === 0 ? (
        <EmptyState>Belum ada invoice.</EmptyState>
      ) : (
        <ul className="cc-list">
          {visible.map((item) => (
            <InvoiceRow key={item.id} item={item} today={today} showClient={false} />
          ))}
        </ul>
      )}
      {more}
    </section>
  );
}
