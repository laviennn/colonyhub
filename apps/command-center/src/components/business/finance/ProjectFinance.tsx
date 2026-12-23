'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { formatRupiah, isReadyToBill, type BillWhen, type MilestoneStatus } from '@colonyhub/content/business';
import { Fact, RefusalAlert, useMutation, type Refusal } from '../shared';
import { financeHref } from './params';

/** What a project brought in and cost, over all months. Render it only for people with `finance:view`. */
export function ProjectFinancePanel({
  projectId,
  clientId,
  profit: { income, expense, profit },
  canCreate,
}: {
  projectId: string;
  clientId: string;
  /** From `getProjectProfit`. */
  profit: { income: number; expense: number; profit: number };
  canCreate: boolean;
}) {
  return (
    <section className="cc-card cc-stack" aria-labelledby="project-finance">
      <div className="cc-section-head">
        <h2 id="project-finance" className="cc-card-title">
          Keuangan proyek
        </h2>
        {canCreate ? (
          <Link href={`/finance/invoices/new?klien=${clientId}&proyek=${projectId}`} className="cc-btn cc-btn--ghost">
            + Buat invoice
          </Link>
        ) : null}
      </div>
      <dl className="cc-facts cc-facts--wide">
        <Fact term="Pemasukan">
          <Link href={`${financeHref({ daftar: 'invoice', proyek: projectId })}#daftar`} className="cc-text-link">
            {formatRupiah(income)}
          </Link>
        </Fact>
        <Fact term="Pengeluaran">
          <Link
            href={`${financeHref({ daftar: 'pengeluaran', proyek: projectId, dana: 'bisnis', waktu: 'semua' })}#daftar`}
            className="cc-text-link"
          >
            {formatRupiah(expense)}
          </Link>
        </Fact>
        <Fact term="Laba proyek">
          <strong>{formatRupiah(profit)}</strong>
        </Fact>
      </dl>
    </section>
  );
}

/**
 * Bills one milestone. Ready to bill it is a clear button; before that it says that it is early. With an
 * invoice it leads there. Without `finance:view` a milestone has no amount, and this shows nothing.
 */
export function MilestoneInvoiceButton({
  milestone,
  today,
  canCreate,
}: {
  milestone: {
    id: string;
    title: string;
    amount?: number | null;
    invoiceId?: string | null;
    billWhen: BillWhen;
    status: MilestoneStatus;
    dueOn: string | null;
  };
  today: string;
  /** `finance:create`. */
  canCreate: boolean;
}) {
  const router = useRouter();
  const { busy, send } = useMutation();
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const { id, title, amount = null, invoiceId = null } = milestone;
  if (invoiceId) {
    return (
      <Link href={`/finance/invoices/${invoiceId}`} className="cc-btn cc-btn--ghost">
        Buka invoice<span className="cc-sr"> {title}</span>
      </Link>
    );
  }
  if (!amount || !canCreate) return null;
  const isReady = isReadyToBill({ ...milestone, amount, invoiceId }, today);
  const bill = async () => {
    setRefusal(null);
    const answer = await send<{ id: string; warning: string | null }>({
      method: 'POST',
      url: `/api/business/milestones/${id}/invoice`,
      body: {},
    });
    if (answer?.ok) {
      const { id: created, warning } = answer.value;
      router.push(`/finance/invoices/${created}${warning ? '?periksa=1' : ''}`);
    } else if (answer) setRefusal(answer);
  };
  return (
    <>
      <button type="button" className={`cc-btn ${isReady ? 'cc-btn--navy' : 'cc-btn--ghost'}`} aria-disabled={busy} onClick={bill}>
        {isReady ? 'Buat invoice' : 'Tagih lebih awal'}
        <span className="cc-sr"> {title}</span>
      </button>
      {refusal ? <RefusalAlert refusal={refusal} /> : null}
    </>
  );
}
