import { clientDate, fill, type ClientLocale, type ContentSnapshot } from '@colonyhub/content/business';
import type { RecordedAnswer } from '@/lib/review';
import { ContentAnswers } from './ContentAnswers';
import { CONTENT_COPY, REVIEW_COPY } from './copy';
import { OpenedMark } from './OpenedMark';

/** The content of a month as it was sent, by date, with an answer per item. */
export function ContentReview({
  snapshot: { clientName, sentOn, items },
  until,
  openRefs,
  locale,
  answers,
  isFirstVisit,
}: {
  snapshot: ContentSnapshot;
  until: string;
  openRefs: string[];
  locale: ClientLocale;
  answers: RecordedAnswer[];
  isFirstVisit: boolean;
}) {
  const copy = CONTENT_COPY[locale];
  const facts = [
    { term: copy.facts.count, text: String(items.length) },
    { term: copy.facts.sentOn, text: clientDate(sentOn, locale) },
    { term: copy.facts.until, text: until },
  ];
  return (
    <>
      {isFirstVisit ? <OpenedMark /> : null}
      <main id="main" className="wrap rv-main rv-main--single">
        <div className="rv-head">
          <p className="rv-for">
            {copy.preparedFor} <strong>{clientName}</strong>
          </p>
          <h1>{copy.title}</h1>
          <dl className="rv-facts">
            {facts.map(({ term, text }) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
          <p className="rv-intro">{copy.intro}</p>
        </div>
        <ContentAnswers
          items={items.map(({ id, title, caption, assetUrl, channel, format, plannedOn }) => ({
            itemRef: id,
            title,
            caption,
            assetUrl,
            place: fill('{channel} · {format}', { channel: copy.channels[channel], format: copy.formats[format] }),
            date: plannedOn ? clientDate(plannedOn, locale) : copy.noDate,
          }))}
          openRefs={openRefs}
          answers={answers}
          copy={copy}
          form={REVIEW_COPY[locale].form}
        />
      </main>
    </>
  );
}
