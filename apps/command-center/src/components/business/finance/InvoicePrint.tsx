import {
  clientDate,
  formatRupiah,
  type ClientLocale,
  type InvoiceBillingSnapshot,
  type Period,
} from '@colonyhub/content/business';
import type { InvoiceRecord } from '@colonyhub/db';
import type { Letterhead } from '../print/letterhead';
import { BankLogo } from '../shared/BankLogo';
import { bankLogoOf } from '../shared/bank-logos';
import { PrintDocument, PrintFacts, PrintSection, PrintTable, PrintTotals } from '../print/PrintDocument';

const TEXT = {
  id: {
    billedTo: 'Ditagihkan kepada',
    taxId: 'NPWP',
    issued: 'Tanggal terbit',
    due: 'Jatuh tempo',
    project: 'Proyek',
    month: 'Untuk bulan',
    items: 'Rincian',
    description: 'Uraian',
    amount: 'Jumlah',
    payments: 'Pembayaran',
    total: 'Total',
    discount: 'potongan',
    passthrough: 'Dana titipan',
    paid: 'Sudah dibayar',
    withheld: 'Pajak yang Anda potong',
    adjustment: 'Tidak ditagih lagi',
    remaining: 'Sisa tagihan',
    payTo: 'Pembayaran ke',
    holder: 'Atas nama',
    account: 'Nomor rekening',
    mention: 'Sebutkan nomor invoice di berita transfer.',
    notes: 'Catatan',
    draft: 'Draft. Dokumen ini belum terbit dan bukan tagihan.',
    cancelled: 'Invoice ini sudah dibatalkan.',
    settled: 'Lunas',
    closed: 'Ditutup, tidak ada yang perlu dibayar lagi',
  },
  en: {
    billedTo: 'Billed to',
    taxId: 'Tax ID (NPWP)',
    issued: 'Issue date',
    due: 'Due date',
    project: 'Project',
    month: 'For',
    items: 'Details',
    description: 'Description',
    amount: 'Amount',
    payments: 'Payments',
    total: 'Total',
    discount: 'discount',
    passthrough: 'Pass-through cost',
    paid: 'Paid',
    withheld: 'Tax you withheld',
    adjustment: 'No longer due',
    remaining: 'Amount due',
    payTo: 'Pay to',
    holder: 'Account name',
    account: 'Account number',
    mention: 'Please mention the invoice number in your transfer.',
    notes: 'Notes',
    draft: 'Draft. This document has not been issued and is not a bill.',
    cancelled: 'This invoice has been cancelled.',
    settled: 'Paid in full',
    closed: 'Closed, nothing more is due',
  },
} satisfies Record<ClientLocale, Record<string, string>>;

const TAGS: Record<ClientLocale, string> = { en: 'en-GB', id: 'id-ID' };
const monthOf = (period: Period, locale: ClientLocale) =>
  new Intl.DateTimeFormat(TAGS[locale], { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${period}-01T00:00:00Z`),
  );

/** What the client gets. Issued, everything about both parties comes from the moment of issuing. */
export function InvoicePrint({
  invoice,
  billing: { client, bankAccounts, projectName },
  letterhead,
}: {
  invoice: InvoiceRecord;
  billing: Pick<InvoiceBillingSnapshot, 'client' | 'bankAccounts' | 'projectName'>;
  letterhead: Letterhead;
}) {
  const { locale, number, status, state, total, cashPaid, withheld, writtenOffAmount, remaining, notes } = invoice;
  const text = TEXT[locale];
  const isIssued = status === 'terbit';
  const isOpen = isIssued && remaining > 0;
  const due = isIssued ? remaining : total;
  const mark =
    status === 'draft' ? text.draft : status === 'batal' ? text.cancelled : state === 'lunas' ? text.settled : state === 'ditutup' ? text.closed : null;
  const name = `Invoice ${number ?? 'draft'}`;
  const settled = [
    [text.paid, cashPaid],
    [text.withheld, withheld],
    [text.adjustment, writtenOffAmount],
  ] as const;

  return (
    <PrintDocument
      name={name}
      locale={locale}
      letterhead={letterhead}
      mark={mark}
      title={number ? name : 'Invoice'}
      facts={[
        invoice.issueOn && { term: text.issued, text: clientDate(invoice.issueOn, locale) },
        invoice.dueOn && { term: text.due, text: clientDate(invoice.dueOn, locale) },
        projectName && { term: text.project, text: projectName },
        invoice.retainerPeriod && { term: text.month, text: monthOf(invoice.retainerPeriod, locale) },
      ].filter((fact) => typeof fact === 'object' && fact !== null)}
    >
      <PrintSection title={text.billedTo}>
        <p className="pd-strong">{client.name}</p>
        {client.address ? <p className="pd-lines">{client.address}</p> : null}
        {client.taxId ? (
          <p>
            {text.taxId} {client.taxId}
          </p>
        ) : null}
      </PrintSection>

      <PrintSection title={text.items}>
        <PrintTable
          columns={[text.description, text.amount]}
          rows={invoice.lines.map((line) => ({
            title: line.description,
            detail:
              [
                line.kind === 'titipan' && text.passthrough,
                line.quantity > 1 && `${line.quantity} × ${formatRupiah(line.unitPrice)}`,
                line.discount > 0 && `${text.discount} ${formatRupiah(line.discount)}`,
              ]
                .filter(Boolean)
                .join(' · ') || null,
            value: formatRupiah(line.amount),
          }))}
          total={{ title: text.total, detail: null, value: formatRupiah(total) }}
        />
        {isIssued && remaining !== total ? (
          <PrintTable
            columns={[text.payments, text.amount]}
            rows={settled
              .filter(([, amount]) => amount > 0)
              .map(([title, amount]) => ({ title, detail: null, value: formatRupiah(-amount) }))}
          />
        ) : null}
      </PrintSection>

      {status === 'batal' ? null : (
        <div className="pd-section">
          <PrintTotals
            totals={[
              {
                title: text.remaining,
                detail: isOpen && invoice.dueOn ? `${text.due}: ${clientDate(invoice.dueOn, locale)}` : null,
                value: formatRupiah(due),
              },
            ]}
          />
        </div>
      )}

      {(isOpen || status === 'draft') && bankAccounts.length > 0 ? (
        <div className="pd-together">
          <PrintSection title={text.payTo}>
            {bankAccounts.map((account) => {
              const logo = bankLogoOf(account.bank);
              return (
                <div key={`${account.bank} ${account.number}`} className="pd-account">
                  {/* The name stays in words: some logos do not say it, and a client looks for it in their bank app. */}
                  <div>
                    {logo ? <BankLogo logo={logo} alt="" /> : null}
                    <h3>{account.bank}</h3>
                  </div>
                  <PrintFacts
                    facts={[
                      { term: text.account, text: account.number },
                      { term: text.holder, text: account.holder },
                    ]}
                  />
                </div>
              );
            })}
            {number ? <p className="pd-hint">{text.mention}</p> : null}
          </PrintSection>
        </div>
      ) : null}

      {notes ? (
        <PrintSection title={text.notes}>
          <p className="pd-lines">{notes}</p>
        </PrintSection>
      ) : null}
    </PrintDocument>
  );
}
