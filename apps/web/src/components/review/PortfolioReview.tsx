import {
  clientDate,
  fill,
  MAIN_ITEM,
  WORK_TEXT,
  type ClientLocale,
  type PortfolioReviewSnapshot,
  type PortfolioSnapshot,
  type WorkImage,
} from '@colonyhub/content/business';
import { COLONY_UNITS } from '@colonyhub/content';
import type { RecordedAnswer } from '@/lib/review';
import { AnswerProvider, AnswerStatus, DecisionForm } from './DecisionForm';
import { OpenedMark } from './OpenedMark';
import { Section } from './ReportView';
import { PORTFOLIO_COPY } from './showcase-copy';

/** A page for the site, which only goes there when the client allows it. */
export function PortfolioReview({
  snapshot: { clientName, sentOn, work },
  until,
  locale,
  answers,
  isFirstVisit,
}: {
  snapshot: PortfolioReviewSnapshot;
  until: string;
  locale: ClientLocale;
  answers: RecordedAnswer[];
  isFirstVisit: boolean;
}) {
  const copy = PORTFOLIO_COPY[locale];
  const other = locale === 'id' ? 'en' : 'id';
  const recorded = answers.find(({ itemRef }) => itemRef === MAIN_ITEM) ?? null;
  const text = WORK_TEXT[locale];
  const shownName = work.clientName ?? clientName;
  const facts = [
    { term: copy.sentOn, text: clientDate(sentOn, locale) },
    ...(recorded ? [] : [{ term: copy.until, text: until }]),
    { term: text.units, text: COLONY_UNITS.filter(({ slug }) => work.serviceSlugs.some((unit) => unit === slug)).map(({ officialName }) => officialName).join(', ') },
    ...(work.year ? [{ term: text.year, text: String(work.year) }] : []),
  ];
  return (
    <AnswerProvider recorded={recorded}>
      {isFirstVisit ? <OpenedMark /> : null}
      <main id="main" className="wrap rv-main">
        <div className="rv-head">
          <p className="rv-for">{copy.eyebrow}</p>
          <h1>{work.body[locale].title}</h1>
          <p className="rv-intro">{copy.intro}</p>
          <dl className="rv-facts">
            {facts.map(({ term, text: value }) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <aside className="rv-side" aria-labelledby="decision">
          <h2 id="decision">{copy.sideHeading}</h2>
          <AnswerStatus waiting={copy.waiting} toAnswer={copy.toAnswer} toResult={copy.toResult} results={copy.form.results} />
        </aside>

        <div className="rv-body">
          <Picture image={work.heroImage} locale={locale} isFirst />
          <WorkText work={work} locale={locale} />
          {work.gallery.length > 0 ? (
            <Section id="gallery" title={text.gallery}>
              {work.gallery.map((image, index) => (
                <Picture key={index} image={image} locale={locale} />
              ))}
            </Section>
          ) : null}
          <section className="rv-other" lang={other} aria-labelledby="other-language">
            <div>
              <p className="rv-detail" lang={locale}>
                {copy.otherLanguage}
              </p>
              <h2 id="other-language" className="rv-other-title">
                {work.body[other].title}
              </h2>
            </div>
            <WorkText work={work} locale={other} />
          </section>
          <DecisionForm
            itemRef={MAIN_ITEM}
            copy={copy.form}
            subject={[{ term: copy.subject, text: work.body[locale].title }]}
            extras={[
              {
                kind: 'choice',
                name: 'showClientName',
                label: copy.nameLegend,
                term: copy.nameTerm,
                error: copy.nameError,
                options: [
                  { value: true, label: copy.showName.label, hint: fill(copy.showName.hint, { client: shownName }) },
                  { value: false, ...copy.hideName },
                ],
              },
            ]}
          />
        </div>
      </main>
    </AnswerProvider>
  );
}

function WorkText({ work, locale }: { work: PortfolioSnapshot; locale: ClientLocale }) {
  const text = WORK_TEXT[locale];
  const { summary, challenge, execution, approach, outcomes } = work.body[locale];
  return (
    <>
      <p className="rv-text">{summary}</p>
      {([['challenge', challenge], ['execution', execution], ['approach', approach]] as const).map(([name, value]) => (
        <Section key={name} id={`${name}-${locale}`} title={text[name]}>
          <p className="rv-text">{value}</p>
        </Section>
      ))}
      {outcomes.length > 0 ? (
        <Section id={`outcomes-${locale}`} title={text.outcomes}>
          <ul className="rv-rows">
            {outcomes.map((outcome, index) => (
              <li key={index}>
                <div>
                  <p>{outcome.text}</p>
                  <p className="rv-detail">
                    {text.source}: {outcome.source}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}

function Picture({ image: { src, width, height, alt }, locale, isFirst }: { image: WorkImage; locale: ClientLocale; isFirst?: boolean }) {
  // Not next/image: its cache would go on showing an image that was taken off the site.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="rv-image" src={src} width={width} height={height} alt={alt[locale]} loading={isFirst ? undefined : 'lazy'} />;
}
