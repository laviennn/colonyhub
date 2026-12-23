import {
  clientDate,
  formatRupiah,
  MAIN_ITEM,
  monthlyDuration,
  ON_APPROVAL,
  proposalTotals,
  UNIT_SLUGS,
  type ClientLocale,
  type ProposalDraft,
  type ProposalSnapshot,
  type UnitSlug,
} from '@colonyhub/content/business';
import { COLONY_UNITS } from '@colonyhub/content';
import type { RecordedAnswer } from '@/lib/review';
import { fill, listed, REVIEW_COPY, type ReviewCopy } from './copy';
import { AnswerProvider, AnswerStatus, DecisionForm } from './DecisionForm';
import { OpenedMark } from './OpenedMark';

const unitName = (unit: UnitSlug) => COLONY_UNITS.find(({ slug }) => slug === unit)!.officialName;

type Text = ReviewCopy['proposal'];
type Line = ProposalDraft['lines'][number];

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
  const { proposal: text, parts, form } = REVIEW_COPY[locale];
  const { content, number, versionNo, clientName } = snapshot;
  const { lines, monthly } = content;
  const day = (date: string) => clientDate(date, locale);
  const once = lines.filter(({ billing }) => billing === 'sekali');
  const perMonth = lines.filter(({ billing }) => billing === 'bulanan');
  const totals = [
    { label: text.totalOnce, lines: once },
    { label: text.totalMonthly, lines: perMonth },
  ]
    .filter((total) => total.lines.length > 0)
    .map((total) => ({ label: total.label, ...sumOf(total.lines, text) }));
  // Decides both which sections there are and what an approval says it covers. Work and prices always are.
  const has = {
    summary: content.summary !== '',
    exclusions: content.exclusions.length > 0,
    installments: content.installments.length > 0,
    monthly: monthly !== null && perMonth.length > 0,
    milestones: content.milestones.length > 0,
    assumptions: content.assumptions !== '',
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
  const validUntil = `${day(snapshot.validUntil)}, ${text.endOfDay}`;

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
            <Fact term={text.number}>{number}</Fact>
            <Fact term={text.version}>{versionNo}</Fact>
            <Fact term={text.sentOn}>{day(snapshot.sentOn)}</Fact>
            <Fact term={text.validUntil}>{validUntil}</Fact>
          </dl>
        </div>

        <aside className="rv-side" aria-labelledby="totals">
          <h2 id="totals">{text.totalsHeading}</h2>
          <dl className="rv-totals">
            {totals.map(({ label, amount, passthrough }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <strong>{amount}</strong>
                  {passthrough ? <span>{passthrough}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
          <AnswerStatus waiting={text.waiting} toAnswer={text.toAnswer} toResult={text.toResult} results={form.results} />
        </aside>

        <div className="rv-body">
          {has.summary ? (
            <Section id="summary" title={text.summary}>
              <p className="rv-text">{content.summary}</p>
            </Section>
          ) : null}

          <Section id="scope" title={text.scope}>
            {UNIT_SLUGS.filter((unit) => content.scope.some((row) => row.unit === unit)).map((unit) => (
              <div key={unit} className="rv-group">
                <h3>{unitName(unit)}</h3>
                <Bullets rows={content.scope.filter((row) => row.unit === unit)} />
              </div>
            ))}
          </Section>

          {has.exclusions ? (
            <Section id="exclusions" title={text.exclusions}>
              <Bullets rows={content.exclusions} />
              <p className="rv-hint">{text.exclusionsIntro}</p>
            </Section>
          ) : null}

          <Section id="price" title={text.price}>
            <p className="rv-hint">
              {text.currency} {once.length > 0 && perMonth.length > 0 ? text.twoKinds : ''}
            </p>
            <PriceGroup title={text.once} total={text.totalOnce} lines={once} text={text} />
            <PriceGroup title={text.monthly} total={text.totalMonthly} lines={perMonth} text={text} />
            {lines.some(({ kind }) => kind === 'titipan') ? <p className="rv-hint">{text.passthroughMeaning}</p> : null}
          </Section>

          {has.installments ? (
            <Section id="installments" title={text.installments}>
              <ul className="rv-rows">
                {content.installments.map(({ label, amount, milestoneId, dueOn }, index) => {
                  const milestone = content.milestones.find(({ id }) => id === milestoneId);
                  const due = dueOn ? day(dueOn) : ON_APPROVAL[locale];
                  return (
                    <Row
                      key={index}
                      title={label}
                      detail={milestone ? fill(text.afterMilestone, { milestone: milestone.title }) : due}
                    >
                      {formatRupiah(amount)}
                    </Row>
                  );
                })}
              </ul>
              {content.installments.length > 1 ? <p className="rv-hint">{text.installmentsIntro}</p> : null}
            </Section>
          ) : null}

          {monthly && has.monthly ? (
            <Section id="monthly" title={text.monthlyTerms}>
              <dl className="rv-facts">
                <Fact term={text.startsOn}>{monthly.startsOn ? day(monthly.startsOn) : ON_APPROVAL[locale]}</Fact>
                <Fact term={text.duration}>{monthlyDuration(monthly.months, locale)}</Fact>
                <Fact term={text.invoiceDay}>
                  {fill(text.everyMonth, { day: monthly.issueDay })}
                  {monthly.issueDay > 28 ? `. ${text.shortMonths}` : ''}
                </Fact>
              </dl>
            </Section>
          ) : null}

          {has.milestones ? (
            <Section id="milestones" title={text.milestones}>
              <ul className="rv-rows">
                {content.milestones.map(({ title, dueOn }, index) => (
                  <Row key={index} title={title} isPlain>
                    {dueOn ? day(dueOn) : text.noDate}
                  </Row>
                ))}
              </ul>
            </Section>
          ) : null}

          {has.assumptions ? (
            <Section id="assumptions" title={text.assumptions}>
              <p className="rv-text">{content.assumptions}</p>
            </Section>
          ) : null}

          <DecisionForm
            itemRef={MAIN_ITEM}
            copy={{ ...form, meaning: { ...form.meaning, setuju: fill(form.meaning.setuju, { parts: approved }) } }}
            subject={[
              { term: 'Proposal', text: content.title },
              { term: text.number, text: `${number}, ${text.version.toLowerCase()} ${versionNo}` },
              ...totals.map(({ label, amount }) => ({ term: label, text: amount })),
              { term: text.validUntil, text: validUntil },
            ]}
          />
        </div>
      </main>
    </AnswerProvider>
  );
}

/** The same sums as in the Command Center, for the lines of one kind of billing. */
function sumOf(lines: Line[], text: Text) {
  const { once, monthly, passthrough } = proposalTotals({ lines });
  return {
    amount: formatRupiah(once + monthly),
    passthrough: passthrough > 0 ? fill(text.ofWhichPassthrough, { amount: formatRupiah(passthrough) }) : null,
  };
}

function PriceGroup({ title, total, lines, text }: { title: string; total: string; lines: Line[]; text: Text }) {
  if (lines.length === 0) return null;
  const { amount, passthrough } = sumOf(lines, text);
  return (
    <div className="rv-group">
      <h3>{title}</h3>
      <ul className="rv-rows">
        {lines.map((line, index) => (
          <Row
            key={index}
            title={line.description}
            detail={[line.unit && unitName(line.unit), line.kind === 'titipan' && text.passthrough]
              .filter(Boolean)
              .join(' · ')}
          >
            {formatRupiah(line.amount)}
          </Row>
        ))}
        <li className="rv-sum">
          <div>
            <p>{total}</p>
            {passthrough ? <p className="rv-detail">{passthrough}</p> : null}
          </div>
          <strong>{amount}</strong>
        </li>
      </ul>
    </div>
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

function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Row({
  title,
  detail,
  isPlain = false,
  children,
}: {
  title: string;
  detail?: string;
  isPlain?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li>
      <div>
        <p>{title}</p>
        {detail ? <p className="rv-detail">{detail}</p> : null}
      </div>
      {isPlain ? <span>{children}</span> : <strong>{children}</strong>}
    </li>
  );
}

const Bullets = ({ rows }: { rows: { text: string }[] }) => (
  <ul className="rv-bullets">
    {rows.map(({ text }, index) => (
      <li key={index}>{text}</li>
    ))}
  </ul>
);
