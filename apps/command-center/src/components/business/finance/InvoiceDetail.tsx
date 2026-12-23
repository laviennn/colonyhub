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
              Record payment
            </button>
          ) : null}
          {isDraft && !isEditable && askIssue ? (
            <button type="button" className="cc-btn cc-btn--lime" onClick={() => askIssue(revision)}>
              Issue…
            </button>
          ) : null}
          {invoice.status === 'batal' && access.create ? (
            <button type="button" className="cc-btn cc-btn--navy" aria-disabled={busy} onClick={duplicate}>
              Duplicate as draft
            </button>
          ) : null}
          <Link href={`/finance/invoices/${invoice.id}/print`} className="cc-btn cc-btn--ghost">
            {isDraft ? 'Print preview' : 'Print or PDF'}
          </Link>
        </div>
      </div>

      {refusal ? <RefusalAlert refusal={refusal} /> : null}
      {isAnonymized ? <p className="cc-alert">The personal data of this client has been deleted. The invoice can only be read.</p> : null}
      {isDraft && hasToCheck ? (
        <p className="cc-alert">
          <strong>Check the lines.</strong> There is no proposal to split the amount of this milestone, so all of it is on one line under the first unit of the project.
        </p>
      ) : null}
      {invoice.status === 'batal' ? (
        <p className="cc-alert">
          This invoice is cancelled{invoice.number ? ' and its number is not used again' : ''}. Reason: {invoice.voidReason}
        </p>
      ) : null}
      {invoice.writtenOffAmount > 0 ? (
        <p className="cc-alert">
          The remaining {formatRupiah(invoice.writtenOffAmount)} was written off on {formatDate(invoice.writtenOffOn!)} and does not count as income. Reason: {invoice.writeOffReason}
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
              Summary
            </h2>
            <dl className="cc-facts cc-facts--wide">
              <Fact term="Project" empty="No project">
                {projectName}
              </Fact>
              <Fact term="Issued" empty="Not issued">
                {invoice.issueOn ? formatDate(invoice.issueOn) : null}
              </Fact>
              <Fact term="Due" empty="None yet">
                {invoice.dueOn ? formatDate(invoice.dueOn) : null}
              </Fact>
              {invoice.retainerPeriod ? <Fact term="For month">{formatPeriod(invoice.retainerPeriod)}</Fact> : null}
              <Fact term="Model" empty="No model">
                {modelName(invoice.model)}
              </Fact>
              <Fact term="Language">{LOCALE_LABELS[invoice.locale]}</Fact>
              {invoice.notes ? <Fact term="Notes">{invoice.notes}</Fact> : null}
            </dl>
          </section>
          <section className="cc-card cc-stack" aria-labelledby="invoice-lines">
            <h2 id="invoice-lines" className="cc-card-title">
              What is billed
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
                        line.discount > 0 && `discount ${formatRupiah(line.discount)}`,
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
                  <Sum term="Money received" amount={invoice.cashPaid} />
                  {invoice.withheld > 0 ? <Sum term="Tax withheld by client" amount={invoice.withheld} /> : null}
                  {invoice.writtenOffAmount > 0 ? <Sum term="Written off" amount={invoice.writtenOffAmount} /> : null}
                  <Sum term="Amount due" amount={invoice.remaining} isMain />
                </>
              ) : null}
            </dl>
          </section>
        </>
      )}

      {isDraft ? null : (
        <section className="cc-card cc-stack" aria-labelledby="invoice-payments">
          <h2 id="invoice-payments" className="cc-card-title">
            Payments
          </h2>
          {payments.length === 0 ? (
            <EmptyState>No payments yet.</EmptyState>
          ) : (
            <ul className="cc-list">
              {payments.map((payment) => (
                <li key={payment.id} className="cc-list-row cc-client-row">
                  <div className="cc-list-main">
                    <p className="cc-list-title">
                      {formatRupiah(payment.cashAmount)}
                      {payment.withheldAmount > 0 ? ` + tax withheld ${formatRupiah(payment.withheldAmount)}` : ''}
                    </p>
                    <p className="cc-list-meta">
                      {payment.status === 'batal' ? <span className="cc-badge cc-badge--archived">Cancelled</span> : null}
                      <span>{formatDate(payment.receivedOn)}</span>
                      <span>{METHOD_LABELS[payment.method]}</span>
                      {payment.reference ? <span className="cc-anywhere">{payment.reference}</span> : null}
                      {payment.proofFileId ? (
                        <a href={`/api/business/files/${payment.proofFileId}`} target="_blank" rel="noreferrer" className="cc-text-link">
                          View proof<span className="cc-sr"> (new tab)</span>
                        </a>
                      ) : null}
                    </p>
                    {payment.voidReason ? <p className="cc-ss-muted">Reason: {payment.voidReason}</p> : null}
                  </div>
                  {payment.status === 'sah' && access.delete ? (
                    <button
                      type="button"
                      className="cc-btn cc-btn--ghost"
                      onClick={() => setDialog({ kind: 'void-payment', payment })}
                    >
                      Cancel<span className="cc-sr"> payment {formatRupiah(payment.cashAmount)}</span>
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
            Other actions
          </h2>
          {hasPayments ? (
            <p className="cc-ss-muted">An invoice with payments can only be cancelled after its payments are cancelled.</p>
          ) : null}
          <div className="cc-actions">
            {isIssued && invoice.remaining > 0 ? (
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setDialog({ kind: 'write-off' })}>
                Write off the rest
              </button>
            ) : null}
            {invoice.writtenOffAmount > 0 ? (
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setDialog({ kind: 'undo-write-off' })}>
                Bill the rest again
              </button>
            ) : null}
            {hasPayments ? null : (
              <button type="button" className="cc-btn cc-btn--danger" onClick={() => setDialog({ kind: 'void' })}>
                {isDraft ? 'Cancel draft' : 'Cancel invoice'}
              </button>
            )}
          </div>
        </section>
      ) : null}

      <ActionDialog
        open={dialog?.kind === 'issue'}
        title="Issue invoice"
        submitLabel="Issue"
        fields={{ issueOn: { label: 'Issue date', type: 'date' }, dueOn: { label: 'Due', type: 'date' } }}
        values={{ issueOn: today, dueOn: shiftDate(today, { days: termOf(invoice) }) }}
        mutation={(patch) => ({
          method: 'POST',
          url: `${url}/issue`,
          // Of the content that was on the screen. A newer one has to be read first.
          body: { expectedRevision: dialog?.kind === 'issue' ? dialog.revision : revision, patch },
        })}
        onClose={close}
        onDone={finish('Invoice issued.')}
      >
        <p>
          The invoice for <strong className="cc-anywhere">{clientName}</strong> gets a number, and its content can no longer be changed. colonyhub does not send it by itself: print it to PDF, then send it to the client.
        </p>
      </ActionDialog>
      <SidePanel open={dialog?.kind === 'pay'} onClose={close} title="Record payment">
        <PaymentForm
          invoiceId={invoice.id}
          remaining={invoice.remaining}
          onCancel={close}
          onSaved={finish('Payment saved.')}
        />
      </SidePanel>
      <ActionDialog
        open={dialog?.kind === 'void'}
        title={isDraft ? 'Cancel draft' : 'Cancel invoice'}
        submitLabel={isDraft ? 'Cancel draft' : 'Cancel invoice'}
        fields={{ reason: { label: 'Reason' } }}
        values={{ reason: '' }}
        mutation={({ reason }) => ({ method: 'POST', url: `${url}/void`, body: { expectedRevision: revision, reason } })}
        onClose={close}
        onDone={finish(isDraft ? 'Draft cancelled.' : 'Invoice cancelled.')}
      >
        <p>The invoice is kept and can be duplicated as a new draft.{isDraft ? '' : ' Its number is not used again.'}</p>
      </ActionDialog>
      <ActionDialog
        open={dialog?.kind === 'void-payment'}
        title="Cancel payment"
        submitLabel="Cancel payment"
        fields={{ reason: { label: 'Reason' } }}
        values={{ reason: '' }}
        mutation={({ reason }) => ({
          method: 'POST',
          url: `/api/business/payments/${dialog?.kind === 'void-payment' ? dialog.payment.id : ''}/void`,
          body: { reason },
        })}
        onClose={close}
        onDone={finish('Payment cancelled.')}
      >
        <p>This payment leaves all reports and the amount due goes back up. Its record stays visible here.</p>
      </ActionDialog>
      <WriteOffDialog
        open={dialog?.kind === 'write-off'}
        invoiceId={invoice.id}
        revision={revision}
        remaining={invoice.remaining}
        onClose={close}
        onDone={finish('The rest is written off.')}
      />
      <ConfirmDialog
        open={dialog?.kind === 'undo-write-off'}
        title="Bill the rest again"
        submitLabel="Bill again"
        mutation={{ method: 'POST', url: `${url}/write-off`, body: { expectedRevision: revision, writeOff: null } }}
        onClose={close}
        onDone={finish('The amount due is open again.')}
      >
        <p>{formatRupiah(invoice.writtenOffAmount)} becomes an amount due on this invoice again.</p>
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
