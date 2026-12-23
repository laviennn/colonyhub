import {
  clientMoment,
  fill,
  PROPOSAL_TEXT,
  proposalDocument,
  type ClientLocale,
} from '@colonyhub/content/business';
import type { SentVersion } from '@colonyhub/db';
import type { Letterhead } from '../print/letterhead';
import { PrintDocument, PrintFacts, PrintList, PrintSection, PrintTable, PrintTotals } from '../print/PrintDocument';

/** Only what paper needs besides the texts that the client reads on the review page. */
const PRINT_TEXT: Record<
  ClientLocale,
  { amount: string; payment: string; milestone: string; date: string; replaced: string }
> = {
  id: {
    amount: 'Jumlah',
    payment: 'Pembayaran',
    milestone: 'Tahapan',
    date: 'Tanggal',
    replaced: 'Versi ini sudah diganti dengan versi {version}.',
  },
  en: {
    amount: 'Amount',
    payment: 'Payment',
    milestone: 'Milestone',
    date: 'Date',
    replaced: 'This version has been replaced by version {version}.',
  },
};

/** A sent version on paper, with the same parts, words and sums as the page that the client opens. */
export function ProposalPrint({
  sent: { snapshot, approval },
  currentVersion,
  letterhead,
}: {
  sent: SentVersion;
  currentVersion: number;
  letterhead: Letterhead;
}) {
  const { number, versionNo, clientName, content } = snapshot;
  const { locale, title } = content;
  const text = PROPOSAL_TEXT[locale];
  const print = PRINT_TEXT[locale];
  const document = proposalDocument(snapshot, locale);
  const version = `${text.version.toLowerCase()} ${versionNo}`;

  return (
    <PrintDocument name={`Proposal ${number} ${version}`} locale={locale} letterhead={letterhead}>
      <div className="pd-title">
        {versionNo < currentVersion ? (
          <p className="pd-mark">{fill(print.replaced, { version: currentVersion })}</p>
        ) : null}
        <p>
          {text.preparedFor} <span className="pd-strong">{clientName}</span>
        </p>
        <h1>{title}</h1>
        <PrintFacts facts={document.facts} />
      </div>

      <PrintSection title={text.totalsHeading}>
        <PrintTotals totals={document.prices.map(({ total }) => total)} />
      </PrintSection>

      {document.summary ? (
        <PrintSection title={text.summary}>
          <p className="pd-lines">{document.summary}</p>
        </PrintSection>
      ) : null}

      <PrintSection title={text.scope}>
        {document.scope.map(({ unit, items }) => (
          <div key={unit}>
            <h3>{unit}</h3>
            <PrintList items={items} />
          </div>
        ))}
      </PrintSection>

      {document.exclusions.length > 0 ? (
        <PrintSection title={text.exclusions}>
          <PrintList items={document.exclusions} />
          <p className="pd-hint">{text.exclusionsIntro}</p>
        </PrintSection>
      ) : null}

      <PrintSection title={text.price}>
        <p className="pd-hint pd-lead">{document.priceIntro}</p>
        {document.prices.map((group) => (
          <PrintTable key={group.title} columns={[group.title, print.amount]} rows={group.rows} total={group.total} />
        ))}
        {document.passthroughNote ? <p className="pd-hint">{document.passthroughNote}</p> : null}
      </PrintSection>

      {document.installments.length > 0 ? (
        <PrintSection title={text.installments}>
          <PrintTable columns={[print.payment, print.amount]} rows={document.installments} />
          {document.installments.length > 1 ? <p className="pd-hint">{text.installmentsIntro}</p> : null}
        </PrintSection>
      ) : null}

      {document.monthly ? (
        <PrintSection title={text.monthlyTerms}>
          <PrintFacts facts={document.monthly} />
        </PrintSection>
      ) : null}

      {document.milestones.length > 0 ? (
        <PrintSection title={text.milestones}>
          <PrintTable columns={[print.milestone, print.date]} rows={document.milestones} />
        </PrintSection>
      ) : null}

      {document.assumptions ? (
        <PrintSection title={text.assumptions}>
          <p className="pd-lines">{document.assumptions}</p>
        </PrintSection>
      ) : null}

      {approval ? (
        <div className="pd-together">
          <PrintSection title={text.approved}>
            <p>
              {text.approvedBy} <span className="pd-strong">{approval.name}</span>,{' '}
              {clientMoment(approval.decidedAt, locale)}. {text.version} {versionNo}.
            </p>
          </PrintSection>
        </div>
      ) : null}
    </PrintDocument>
  );
}
