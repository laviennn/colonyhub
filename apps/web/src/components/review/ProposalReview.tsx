import {
  fill,
  MAIN_ITEM,
  PROPOSAL_TEXT,
  proposalDocument,
  type ClientLocale,
  type DocumentFact,
  type DocumentRow,
  type ProposalSnapshot,
} from '@colonyhub/content/business';
import type { RecordedAnswer } from '@/lib/review';
import { listed, REVIEW_COPY } from './copy';
import { AnswerProvider, AnswerStatus, DecisionForm } from './DecisionForm';
import { OpenedMark } from './OpenedMark';

/**
 * The proposal as it was sent. Rows are keyed by their place: keys are part of the page source, and the
 * ids of the rows are no business of the reader.
 */
export function ProposalReview({
  snapshot,
  locale,
  answers,
  isFirstVisit,
}: {
  snapshot: ProposalSnapshot;
  locale: ClientLocale;
  answers: RecordedAnswer[];
  isFirstVisit: boolean;
}) {
  const { proposal: page, parts, form } = REVIEW_COPY[locale];
  const text = PROPOSAL_TEXT[locale];
  const { content, number, versionNo, clientName } = snapshot;
  const document = proposalDocument(snapshot, locale);
  const { prices, monthly } = document;
  const totals = prices.map(({ total }) => total);
  const has = {
    summary: document.summary !== null,
    exclusions: document.exclusions.length > 0,
    installments: document.installments.length > 0,
    monthly: monthly !== null,
    milestones: document.milestones.length > 0,
    assumptions: document.assumptions !== null,
  };
  const approved = listed(
    [
      has.summary && parts.summary,
      parts.scope,
      has.exclusions && parts.exclusions,
      parts.price,
      (has.installments || has.monthly) && parts.payment,
      has.milestones && parts.milestones,
      has.assumptions && parts.assumptions,
    ].filter((part) => part !== false),
    locale,
  );

  return (
    <AnswerProvider recorded={answers.find(({ itemRef }) => itemRef === MAIN_ITEM) ?? null}>
      {isFirstVisit ? <OpenedMark /> : null}
      <main id="main" className="wrap rv-main">
        <div className="rv-head">
          <p className="rv-for">
            {text.preparedFor} <strong>{clientName}</strong>
          </p>
          <h1>{content.title}</h1>
          <dl className="rv-facts">
            {document.facts.map((fact) => (
              <Fact key={fact.term} {...fact} />
            ))}
          </dl>
        </div>

        <aside className="rv-side" aria-labelledby="totals">
          <h2 id="totals">{text.totalsHeading}</h2>
          <dl className="rv-totals">
            {totals.map(({ title, value, detail }) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>
                  <strong>{value}</strong>
                  {detail ? <span>{detail}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
          <AnswerStatus waiting={page.waiting} toAnswer={page.toAnswer} toResult={page.toResult} results={form.results} />
        </aside>

        <div className="rv-body">
          {has.summary ? (
            <Section id="summary" title={text.summary}>
              <p className="rv-text">{document.summary}</p>
            </Section>
          ) : null}

          <Section id="scope" title={text.scope}>
            {document.scope.map(({ title, items }, index) => (
              <div key={index} className="rv-group">
                <h3>{title}</h3>
                <Bullets items={items} />
              </div>
            ))}
          </Section>

          {has.exclusions ? (
            <Section id="exclusions" title={text.exclusions}>
              <Bullets items={document.exclusions} />
              <p className="rv-hint">{text.exclusionsIntro}</p>
            </Section>
          ) : null}

          <Section id="price" title={text.price}>
            <p className="rv-hint">{document.priceIntro}</p>
            {prices.map(({ title, rows, total }) => (
              <div key={title} className="rv-group">
                <h3>{title}</h3>
                <ul className="rv-rows">
                  {rows.map((row, index) => (
                    <Row key={index} {...row} />
                  ))}
                  <Row {...total} isSum />
                </ul>
              </div>
            ))}
            {document.passthroughNote ? <p className="rv-hint">{document.passthroughNote}</p> : null}
          </Section>

          {has.installments ? (
            <Section id="installments" title={text.installments}>
              <ul className="rv-rows">
                {document.installments.map((row, index) => (
                  <Row key={index} {...row} />
                ))}
              </ul>
              {document.installments.length > 1 ? <p className="rv-hint">{text.installmentsIntro}</p> : null}
            </Section>
          ) : null}

          {monthly ? (
            <Section id="monthly" title={text.monthlyTerms}>
              <dl className="rv-facts">
                {monthly.map((fact) => (
                  <Fact key={fact.term} {...fact} />
                ))}
              </dl>
            </Section>
          ) : null}

          {has.milestones ? (
            <Section id="milestones" title={text.milestones}>
              <ul className="rv-rows">
                {document.milestones.map((row, index) => (
                  <Row key={index} {...row} isPlain />
                ))}
              </ul>
            </Section>
          ) : null}

          {has.assumptions ? (
            <Section id="assumptions" title={text.assumptions}>
              <p className="rv-text">{document.assumptions}</p>
            </Section>
          ) : null}

          <DecisionForm
            itemRef={MAIN_ITEM}
            copy={{ ...form, meaning: { ...form.meaning, setuju: fill(form.meaning.setuju, { parts: approved }) } }}
            subject={[
              { term: 'Proposal', text: content.title },
              { term: text.number, text: `${number}, ${text.version.toLowerCase()} ${versionNo}` },
              ...totals.map(({ title, value }) => ({ term: title, text: value })),
              document.validUntil,
            ]}
          />
        </div>
      </main>
    </AnswerProvider>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section className="rv-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <div>{children}</div>
    </section>
  );
}

function Fact({ term, text }: DocumentFact) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>{text}</dd>
    </div>
  );
}

function Row({ title, detail, value, isPlain, isSum }: DocumentRow & { isPlain?: boolean; isSum?: boolean }) {
  return (
    <li className={isSum ? 'rv-sum' : undefined}>
      <div>
        <p>{title}</p>
        {detail ? <p className="rv-detail">{detail}</p> : null}
      </div>
      {isPlain ? <span>{value}</span> : <strong>{value}</strong>}
    </li>
  );
}

const Bullets = ({ items }: { items: string[] }) => (
  <ul className="rv-bullets">
    {items.map((item, index) => (
      <li key={index}>{item}</li>
    ))}
  </ul>
);
