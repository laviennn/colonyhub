import {
  clientDate,
  clientPeriod,
  fill,
  REPORT_TEXT,
  reportReadingMinutes,
  type ClientLocale,
  type ReportSnapshot,
} from '@colonyhub/content/business';
import { OpenedMark } from './OpenedMark';

/** A monthly report. The client only reads it, so there is no form. */
export function ReportView({
  snapshot: { clientName, projectName, period, sharedOn, content },
  until,
  locale,
  isFirstVisit,
}: {
  snapshot: ReportSnapshot;
  /** The last moment to read it, in words. */
  until: string;
  locale: ClientLocale;
  isFirstVisit: boolean;
}) {
  const text = REPORT_TEXT[locale];
  const facts = [
    { term: text.project, text: projectName },
    { term: text.sharedOn, text: clientDate(sharedOn, locale) },
    { term: text.until, text: until },
  ];
  return (
    <>
      {isFirstVisit ? <OpenedMark /> : null}
      <main id="main" className="wrap rv-main rv-main--single">
        <div className="rv-head">
          <p className="rv-for">
            {text.preparedFor} <strong>{clientName}</strong>
          </p>
          <h1>
            {text.title} {clientPeriod(period, locale)}
          </h1>
          <dl className="rv-facts">
            {facts.map(({ term, text: value }) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="rv-hint">{fill(text.reading, { minutes: reportReadingMinutes(content) })}</p>
        </div>
        <div className="rv-body">
          <Section id="result" title={text.result}>
            <p className="rv-text">{content.result}</p>
          </Section>
          {content.metrics.length > 0 ? (
            <Section id="metrics" title={text.metrics}>
              <ul className="rv-rows">
                {content.metrics.map(({ label, value, previous, source }, index) => (
                  <li key={index}>
                    <div>
                      <p>{label}</p>
                      <p className="rv-detail">
                        {text.source}: {source}
                      </p>
                    </div>
                    <div className="rv-metric">
                      <strong>{value}</strong>
                      {previous ? (
                        <p className="rv-detail">
                          {text.previous}: {previous}
                        </p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
          <Section id="cause" title={text.cause}>
            <p className="rv-text">{content.cause}</p>
          </Section>
          <Section id="next" title={text.nextSteps}>
            <ul className="rv-bullets">
              {content.nextSteps.map((step, index) => (
                <li key={index}>{step}</li>
              ))}
            </ul>
          </Section>
        </div>
      </main>
    </>
  );
}

export function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section className="rv-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <div>{children}</div>
    </section>
  );
}
