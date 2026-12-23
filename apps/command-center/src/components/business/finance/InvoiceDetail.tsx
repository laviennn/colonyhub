'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { formatRupiah, shiftDate } from '@colonyhub/content/business';
import { ConfirmDialog } from '../proposals/ConfirmDialog';
import {
  EmptyState,
  Fact,
  formatDate,
  formatPeriod,
  LOCALE_LABELS,
  RefusalAlert,
  SidePanel,
  UNIT_LABELS,
  useMutation,
  useNotice,
  type Refusal,
} from '../shared';
import { InvoiceEditor } from './InvoiceEditor';
import { INVOICE_KIND_LABELS, LINE_KIND_LABELS, METHOD_LABELS } from './labels';
import { ActionDialog, InvoiceBadge, modelName } from './parts';
import { PaymentForm } from './PaymentForm';
import type { FinanceAccess, InvoiceView, PaymentView } from './types';
import { WriteOffDialog } from './WriteOffDialog';

const DUE_IN_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The days a client gets to pay: those of the draft, for example of its retainer, or two weeks. */
const termOf = ({ issueOn, dueOn }: InvoiceView['invoice']) =>
  issueOn && dueOn ? Math.round((Date.parse(dueOn) - Date.parse(issueOn)) / DAY_MS) : DUE_IN_DAYS;

type Dialog =
  | { kind: 'issue'; revision: number }
  | { kind: 'pay' | 'void' | 'write-off' | 'undo-write-off' }
  | { kind: 'void-payment'; payment: PaymentView };

/** One invoice: its editor while it is a draft, and what became of it afterwards. */
export function InvoiceDetail({
  detail: { invoice, clientName, projectName, payments },
  isAnonymized,
  hasToCheck,
  today,
  access: granted,
}: {
  detail: InvoiceView;
  isAnonymized: boolean;
  /** It came from a milestone without a proposal to split the amount by. */
  hasToCheck: boolean;
  today: string;
  access: FinanceAccess;
}) {
  const access: FinanceAccess = isAnonymized
    ? { create: false, edit: false, publish: false, delete: false, seeClients: granted.seeClients }
    : granted;
  const router = useRouter();
  const notify = useNotice();
  const { busy, send } = useMutation();
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const finish = (text: string) => () => {
    close();
    notify(text);
  };
  const url = `/api/business/invoices/${invoice.id}`;
  const isDraft = invoice.status === 'draft';
  const isIssued = invoice.status === 'terbit';
  const isEditable = isDraft && access.edit;
  const revision = invoice.revision;
  const askIssue = access.publish ? (saved: number) => setDialog({ kind: 'issue', revision: saved }) : null;
  const hasPayments = payments.some(({ status }) => status === 'sah');

  const duplicate = async () => {
    setRefusal(null);
    const answer = await send<{ id: string }>({ method: 'POST', url: `${url}/duplicate`, body: {} });
    if (answer?.ok) router.push(`/finance/invoices/${answer.value.id}`);
    else if (answer) setRefusal(answer);
  };

  return (
    <>
      <div className="cc-page-head cc-client-head">
        <div>
          <Link href="/finance" className="cc-text-link">
            Finance
          </Link>
          <h1 className="cc-anywhere">{invoice.number ?? 'Draft invoice'}</h1>
          <div className="cc-list-meta">
            <InvoiceBadge state={invoice.state} />
            {access.seeClients ? (
              <Link href={`/clients/${invoice.clientId}`} className="cc-text-link">
                {clientName}
              </Link>
            ) : (
              <span className="cc-anywhere">{clientName}</span>
            )}
            {invoice.kind === 'lainnya' ? null : <span>{INVOICE_KIND_LABELS[invoice.kind]}</span>}
          </div>
        </div>
        <div className="cc-actions">
          {isIssued && invoice.remaining > 0 && access.publish ? (
            <button type="button" className="cc-btn cc-btn--lime" onClick={() => setDialog({ kind: 'pay' })}>
              Catat pembayaran
            </button>
          ) : null}
          {isDraft && !isEditable && askIssue ? (
            <button type="button" className="cc-btn cc-btn--lime" onClick={() => askIssue(revision)}>
              Terbitkan…
            </button>
          ) : null}
          {invoice.status === 'batal' && access.create ? (
            <button type="button" className="cc-btn cc-btn--navy" aria-disabled={busy} onClick={duplicate}>
              Duplikat sebagai draft
            </button>
          ) : null}
          <Link href={`/finance/invoices/${invoice.id}/print`} className="cc-btn cc-btn--ghost">
            {isDraft ? 'Lihat contoh cetak' : 'Cetak atau PDF'}
          </Link>
        </div>
      </div>

      {refusal ? <RefusalAlert refusal={refusal} /> : null}
      {isAnonymized ? <p className="cc-alert">Data pribadi klien ini sudah dihapus. Invoicenya hanya bisa dibaca.</p> : null}
      {isDraft && hasToCheck ? (
        <p className="cc-alert">
          <strong>Periksa barisnya.</strong> Tidak ada proposal untuk membagi nominal milestone ini, jadi semuanya masuk
          ke satu baris dengan unit pertama proyek.
        </p>
      ) : null}
      {invoice.status === 'batal' ? (
        <p className="cc-alert">
          Invoice ini dibatalkan{invoice.number ? ' dan nomornya tidak dipakai lagi' : ''}. Alasan: {invoice.voidReason}
        </p>
      ) : null}
      {invoice.writtenOffAmount > 0 ? (
        <p className="cc-alert">
          Sisa {formatRupiah(invoice.writtenOffAmount)} dihapus pada {formatDate(invoice.writtenOffOn!)} dan tidak dihitung
          sebagai pemasukan. Alasan: {invoice.writeOffReason}
        </p>
      ) : null}

      {isEditable ? (
        <InvoiceEditor
          invoice={invoice}
          clientName={clientName}
          projectName={projectName}
          seeClients={access.seeClients}
          onIssue={askIssue}
        />
      ) : (
        <>
          <section className="cc-card cc-stack" aria-labelledby="invoice-summary">
            <h2 id="invoice-summary" className="cc-card-title">
              Ringkasan
            </h2>
            <dl className="cc-facts cc-facts--wide">
              <Fact term="Proyek" empty="Tanpa proyek">
                {projectName}
              </Fact>
              <Fact term="Terbit" empty="Belum terbit">
                {invoice.issueOn ? formatDate(invoice.issueOn) : null}
              </Fact>
              <Fact term="Jatuh tempo" empty="Belum ada">
                {invoice.dueOn ? formatDate(invoice.dueOn) : null}
              </Fact>
              {invoice.retainerPeriod ? <Fact term="Untuk bulan">{formatPeriod(invoice.retainerPeriod)}</Fact> : null}
              <Fact term="Model" empty="Tanpa model">
                {modelName(invoice.model)}
              </Fact>
              <Fact term="Bahasa">{LOCALE_LABELS[invoice.locale]}</Fact>
              {invoice.notes ? <Fact term="Catatan">{invoice.notes}</Fact> : null}
            </dl>
          </section>
          <section className="cc-card cc-stack" aria-labelledby="invoice-lines">
            <h2 id="invoice-lines" className="cc-card-title">
              Yang ditagih
            </h2>
            <ul className="cc-price-rows">
              {invoice.lines.map((line) => (
                <li key={line.id}>
                  <div>
                    <p>{line.description}</p>
                    <p className="cc-ss-muted">
                      {[
                        line.unit && UNIT_LABELS[line.unit],
                        LINE_KIND_LABELS[line.kind],
                        line.quantity > 1 && `${line.quantity} × ${formatRupiah(line.unitPrice)}`,
                        line.discount > 0 && `potongan ${formatRupiah(line.discount)}`,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                  </div>
                  <span>{formatRupiah(line.amount)}</span>
                </li>
              ))}
            </ul>
            <dl className="cc-fin-sums">
              <Sum term="Total" amount={invoice.total} />
              {isIssued ? (
                <>
                  <Sum term="Uang diterima" amount={invoice.cashPaid} />
                  {invoice.withheld > 0 ? <Sum term="Pajak dipotong klien" amount={invoice.withheld} /> : null}
                  {invoice.writtenOffAmount > 0 ? <Sum term="Sisa yang dihapus" amount={invoice.writtenOffAmount} /> : null}
                  <Sum term="Sisa tagihan" amount={invoice.remaining} isMain />
                </>
              ) : null}
            </dl>
          </section>
        </>
      )}

      {isDraft ? null : (
        <section className="cc-card cc-stack" aria-labelledby="invoice-payments">
          <h2 id="invoice-payments" className="cc-card-title">
            Pembayaran
          </h2>
          {payments.length === 0 ? (
            <EmptyState>Belum ada pembayaran.</EmptyState>
          ) : (
            <ul className="cc-list">
              {payments.map((payment) => (
                <li key={payment.id} className="cc-list-row cc-client-row">
                  <div className="cc-list-main">
                    <p className="cc-list-title">
                      {formatRupiah(payment.cashAmount)}
                      {payment.withheldAmount > 0 ? ` + pajak dipotong ${formatRupiah(payment.withheldAmount)}` : ''}
                    </p>
                    <p className="cc-list-meta">
                      {payment.status === 'batal' ? <span className="cc-badge cc-badge--archived">Dibatalkan</span> : null}
                      <span>{formatDate(payment.receivedOn)}</span>
                      <span>{METHOD_LABELS[payment.method]}</span>
                      {payment.reference ? <span className="cc-anywhere">{payment.reference}</span> : null}
                      {payment.proofFileId ? (
                        <a href={`/api/business/files/${payment.proofFileId}`} target="_blank" rel="noreferrer" className="cc-text-link">
                          Lihat bukti<span className="cc-sr"> (tab baru)</span>
                        </a>
                      ) : null}
                    </p>
                    {payment.voidReason ? <p className="cc-ss-muted">Alasan: {payment.voidReason}</p> : null}
                  </div>
                  {payment.status === 'sah' && access.delete ? (
                    <button
                      type="button"
                      className="cc-btn cc-btn--ghost"
                      onClick={() => setDialog({ kind: 'void-payment', payment })}
                    >
                      Batalkan<span className="cc-sr"> pembayaran {formatRupiah(payment.cashAmount)}</span>
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {access.delete && invoice.status !== 'batal' ? (
        <section className="cc-card cc-stack" aria-labelledby="invoice-more">
          <h2 id="invoice-more" className="cc-card-title">
            Tindakan lain
          </h2>
          {hasPayments ? (
            <p className="cc-ss-muted">Invoice yang punya pembayaran baru bisa dibatalkan setelah pembayarannya dibatalkan.</p>
          ) : null}
          <div className="cc-actions">
            {isIssued && invoice.remaining > 0 ? (
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setDialog({ kind: 'write-off' })}>
                Hapus sisa tagihan
              </button>
            ) : null}
            {invoice.writtenOffAmount > 0 ? (
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setDialog({ kind: 'undo-write-off' })}>
                Tagih lagi sisanya
              </button>
            ) : null}
            {hasPayments ? null : (
              <button type="button" className="cc-btn cc-btn--danger" onClick={() => setDialog({ kind: 'void' })}>
                {isDraft ? 'Batalkan draft' : 'Batalkan invoice'}
              </button>
            )}
          </div>
        </section>
      ) : null}

      <ActionDialog
        open={dialog?.kind === 'issue'}
        title="Terbitkan invoice"
        submitLabel="Terbitkan"
        fields={{ issueOn: { label: 'Tanggal terbit', type: 'date' }, dueOn: { label: 'Jatuh tempo', type: 'date' } }}
        values={{ issueOn: today, dueOn: shiftDate(today, { days: termOf(invoice) }) }}
        mutation={(patch) => ({
          method: 'POST',
          url: `${url}/issue`,
          // Of the content that was on the screen. A newer one has to be read first.
          body: { expectedRevision: dialog?.kind === 'issue' ? dialog.revision : revision, patch },
        })}
        onClose={close}
        onDone={finish('Invoice terbit.')}
      >
        <p>
          Invoice untuk <strong className="cc-anywhere">{clientName}</strong> mendapat nomor, dan isinya tidak bisa diubah
          lagi. colonyhub tidak mengirimnya sendiri: cetak ke PDF, lalu kirim ke klien.
        </p>
      </ActionDialog>
      <SidePanel open={dialog?.kind === 'pay'} onClose={close} title="Catat pembayaran">
        <PaymentForm
          invoiceId={invoice.id}
          remaining={invoice.remaining}
          onCancel={close}
          onSaved={finish('Pembayaran tersimpan.')}
        />
      </SidePanel>
      <ActionDialog
        open={dialog?.kind === 'void'}
        title={isDraft ? 'Batalkan draft' : 'Batalkan invoice'}
        submitLabel={isDraft ? 'Batalkan draft' : 'Batalkan invoice'}
        fields={{ reason: { label: 'Alasan' } }}
        values={{ reason: '' }}
        mutation={({ reason }) => ({ method: 'POST', url: `${url}/void`, body: { expectedRevision: revision, reason } })}
        onClose={close}
        onDone={finish(isDraft ? 'Draft dibatalkan.' : 'Invoice dibatalkan.')}
      >
        <p>Invoicenya tetap tersimpan dan bisa diduplikat sebagai draft baru.{isDraft ? '' : ' Nomornya tidak dipakai lagi.'}</p>
      </ActionDialog>
      <ActionDialog
        open={dialog?.kind === 'void-payment'}
        title="Batalkan pembayaran"
        submitLabel="Batalkan pembayaran"
        fields={{ reason: { label: 'Alasan' } }}
        values={{ reason: '' }}
        mutation={({ reason }) => ({
          method: 'POST',
          url: `/api/business/payments/${dialog?.kind === 'void-payment' ? dialog.payment.id : ''}/void`,
          body: { reason },
        })}
        onClose={close}
        onDone={finish('Pembayaran dibatalkan.')}
      >
        <p>Pembayaran ini keluar dari semua laporan dan sisa tagihannya kembali. Catatannya tetap terlihat di sini.</p>
      </ActionDialog>
      <WriteOffDialog
        open={dialog?.kind === 'write-off'}
        invoiceId={invoice.id}
        revision={revision}
        remaining={invoice.remaining}
        onClose={close}
        onDone={finish('Sisa tagihan dihapus.')}
      />
      <ConfirmDialog
        open={dialog?.kind === 'undo-write-off'}
        title="Tagih lagi sisanya"
        submitLabel="Tagih lagi"
        mutation={{ method: 'POST', url: `${url}/write-off`, body: { expectedRevision: revision, writeOff: null } }}
        onClose={close}
        onDone={finish('Sisa tagihan dibuka lagi.')}
      >
        <p>{formatRupiah(invoice.writtenOffAmount)} kembali menjadi sisa tagihan invoice ini.</p>
      </ConfirmDialog>
    </>
  );
}

const Sum = ({ term, amount, isMain = false }: { term: string; amount: number; isMain?: boolean }) => (
  <div className={isMain ? 'cc-fin-main' : undefined}>
    <dt>{term}</dt>
    <dd>{formatRupiah(amount)}</dd>
  </div>
);
