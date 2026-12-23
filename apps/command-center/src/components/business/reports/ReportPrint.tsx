import { clientDate, clientPeriod, REPORT_TEXT, type ClientLocale, type ReportSnapshot } from '@colonyhub/content/business';
import type { Letterhead } from '../print/letterhead';
import { PrintDocument, PrintFacts, PrintList, PrintSection, PrintTable } from '../print/PrintDocument';

/** A report on paper, with the same parts and words as the page that the client opens. */
export function ReportPrint({
  snapshot: { clientName, projectName, period, sharedOn, content },
  isDraft,
  locale,
  letterhead,
}: {
  snapshot: Omit<ReportSnapshot, 'sharedOn'> & { sharedOn: string | null };
  isDraft: boolean;
  locale: ClientLocale;
  letterhead: Letterhead;
}) {
  const text = REPORT_TEXT[locale];
  const month = clientPeriod(period, locale);
  return (
    <PrintDocument name={`${text.title} ${month}`} locale={locale} letterhead={letterhead}>
      <div className="pd-title">
        {isDraft ? <p className="pd-mark">{text.draft}</p> : null}
        <p>
          {text.preparedFor} <span className="pd-strong">{clientName}</span>
        </p>
        <h1>
          {text.title} {month}
        </h1>
        <PrintFacts
          facts={[
            { term: text.project, text: projectName },
            ...(sharedOn ? [{ term: text.sharedOn, text: clientDate(sharedOn, locale) }] : []),
          ]}
        />
      </div>
      {content.metrics.length > 0 ? (
        <PrintSection title={text.metrics}>
          <PrintTable
            columns={[text.metric, month]}
            rows={content.metrics.map(({ label, value, previous, source }) => ({
              title: label,
              detail: [previous && `${text.previous}: ${previous}`, `${text.source}: ${source}`].filter(Boolean).join('. '),
              value,
            }))}
          />
        </PrintSection>
      ) : null}
      <PrintSection title={text.result}>
        <p className="pd-lines">{content.result}</p>
      </PrintSection>
      <PrintSection title={text.cause}>
        <p className="pd-lines">{content.cause}</p>
      </PrintSection>
      <PrintSection title={text.nextSteps}>
        <PrintList items={content.nextSteps} />
      </PrintSection>
    </PrintDocument>
  );
}
