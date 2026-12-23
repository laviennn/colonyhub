import {
  clientDate,
  fill,
  MAIN_ITEM,
  QUOTE_LIMITS,
  type ClientLocale,
  type TestimonialSnapshot,
} from '@colonyhub/content/business';
import type { RecordedAnswer } from '@/lib/review';
import { AnswerProvider, DecisionForm } from './DecisionForm';
import { OpenedMark } from './OpenedMark';
import { TESTIMONIAL_COPY } from './showcase-copy';

/** Asks a client for a quote in their own words, and for permission to show it. */
export function TestimonialForm({
  snapshot: { clientName, projectName, sentOn },
  until,
  locale,
  answers,
  isFirstVisit,
  email,
}: {
  snapshot: TestimonialSnapshot;
  until: string;
  locale: ClientLocale;
  answers: RecordedAnswer[];
  isFirstVisit: boolean;
  /** Where a client takes the quote back. */
  email: string;
}) {
  const copy = TESTIMONIAL_COPY[locale];
  const recorded = answers.find(({ itemRef }) => itemRef === MAIN_ITEM) ?? null;
  const facts = [
    ...(projectName ? [{ term: copy.project, text: projectName }] : []),
    { term: copy.sentOn, text: clientDate(sentOn, locale) },
    ...(recorded ? [] : [{ term: copy.until, text: until }]),
  ];
  return (
    <AnswerProvider recorded={recorded}>
      {isFirstVisit ? <OpenedMark /> : null}
      <main id="main" className="wrap rv-main rv-main--single">
        <div className="rv-head">
          <p className="rv-for">
            {copy.preparedFor} <strong>{clientName}</strong>
          </p>
          <h1>{copy.title}</h1>
          <p className="rv-intro">{copy.intro}</p>
          <dl className="rv-facts">
            {facts.map(({ term, text }) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="rv-body">
          <section className="rv-section" aria-labelledby="usage">
            <h2 id="usage">{copy.usageHeading}</h2>
            <ul className="rv-bullets">
              {copy.usage.map((line) => (
                <li key={line}>{fill(line, { email })}</li>
              ))}
            </ul>
          </section>
          <DecisionForm
            itemRef={MAIN_ITEM}
            copy={copy.form}
            decisions={['setuju', 'tolak']}
            subject={[]}
            hasApprovalNote={false}
            nameKey="personName"
            extras={[
              {
                kind: 'text',
                name: 'quote',
                label: copy.quote.label,
                hint: copy.quote.hint,
                term: copy.quote.term,
                rows: 6,
                min: { length: QUOTE_LIMITS.min, error: copy.quote.tooShort },
                max: QUOTE_LIMITS.max,
                tooLong: copy.quote.tooLong,
              },
              {
                kind: 'text',
                name: 'personRole',
                label: copy.role.label,
                hint: copy.role.hint,
                term: copy.role.term,
                autoComplete: 'organization-title',
                max: 120,
                tooLong: copy.role.tooLong,
              },
              {
                kind: 'consent',
                name: 'consent',
                label: copy.consent.label,
                hint: fill(copy.consent.hint, { email }),
                term: copy.consent.term,
                error: copy.consent.error,
              },
            ]}
          />
        </div>
      </main>
    </AnswerProvider>
  );
}
