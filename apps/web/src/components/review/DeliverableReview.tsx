import { clientDate, MAIN_ITEM, type ClientLocale, type DeliverableSnapshot } from '@colonyhub/content/business';
import type { RecordedAnswer } from '@/lib/review';
import { DELIVERABLE_COPY } from './copy';
import { AnswerProvider, AnswerStatus, DecisionForm } from './DecisionForm';
import { OpenedMark } from './OpenedMark';

/** One result of the work, as a link to where it is, with the answer of the client. */
export function DeliverableReview({
  snapshot: { clientName, projectName, title, linkUrl, sentOn },
  until,
  locale,
  answers,
  isFirstVisit,
}: {
  snapshot: DeliverableSnapshot;
  until: string;
  locale: ClientLocale;
  answers: RecordedAnswer[];
  isFirstVisit: boolean;
}) {
  const copy = DELIVERABLE_COPY[locale];
  const recorded = answers.find(({ itemRef }) => itemRef === MAIN_ITEM) ?? null;
  const facts = [
    { term: copy.project, text: projectName },
    { term: copy.sentOn, text: clientDate(sentOn, locale) },
    ...(recorded ? [] : [{ term: copy.until, text: until }]),
  ];
  return (
    <AnswerProvider recorded={recorded}>
      {isFirstVisit ? <OpenedMark /> : null}
      <main id="main" className="wrap rv-main">
        <div className="rv-head">
          <p className="rv-for">
            {copy.preparedFor} <strong>{clientName}</strong>
          </p>
          <h1>{title}</h1>
          <dl className="rv-facts">
            {facts.map(({ term, text }) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </div>

        <aside className="rv-side" aria-labelledby="result">
          <h2 id="result">{copy.resultHeading}</h2>
          <p>{copy.resultHint}</p>
          <a className="rv-link" href={linkUrl} target="_blank" rel="noopener noreferrer">
            {copy.openResult} {copy.newTab}
          </a>
          <AnswerStatus
            waiting={copy.waiting}
            toAnswer={copy.toAnswer}
            toResult={copy.toResult}
            results={copy.form.results}
          />
        </aside>

        <div className="rv-body">
          <DecisionForm
            itemRef={MAIN_ITEM}
            copy={copy.form}
            decisions={['setuju', 'revisi']}
            subject={[
              { term: copy.subject, text: title },
              { term: copy.link, text: linkUrl },
            ]}
          />
        </div>
      </main>
    </AnswerProvider>
  );
}
