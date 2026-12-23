import type { ReactNode } from 'react';
import type { ClientLocale, DocumentFact, DocumentRow } from '@colonyhub/content/business';
import { HubMarkDefs } from '@colonyhub/ui';
import { DocumentTitle } from './DocumentTitle';
import type { Letterhead } from './letterhead';
import { pageRules } from './page-rules';
import './print.css';

const TAX_ID: Record<ClientLocale, string> = { id: 'NPWP', en: 'Tax ID (NPWP)' };

/**
 * A document of colonyhub on A4: the navy opening, the content and the closing text. The opening is a
 * page of its own (`hasCover`) or the letterhead at the top of the first page. On paper the document is
 * the only thing of the page that is left, see print.css. It is light in both themes.
 *
 * It does not know what it prints. A kind of document brings its content, built with the pieces below.
 * Everything here is drawn on the server, except the title of the page.
 */
export function PrintDocument({
  name,
  locale,
  letterhead,
  hasCover = false,
  mark,
  intro,
  title,
  facts,
  children,
}: {
  /** What the browser calls the PDF, and what stands on every page. Never whom it is for. */
  name: string;
  locale: ClientLocale;
  letterhead: Letterhead;
  hasCover?: boolean;
  /** Why this is not a valid document. With a cover it is on both pages, because they can get separated. */
  mark?: string | null;
  intro?: ReactNode;
  title: string;
  facts: DocumentFact[];
  children: ReactNode;
}) {
  const sender = <Sender letterhead={letterhead} locale={locale} />;
  const warning = mark ? <p className="pd-mark">{mark}</p> : null;
  return (
    <article className="pd" lang={locale}>
      <DocumentTitle title={`${name} - colonyhub`} />
      <style dangerouslySetInnerHTML={{ __html: pageRules(name, locale) }} />
      <HubMarkDefs />
      <header className={`pd-open ${hasCover ? 'pd-cover' : 'pd-letterhead'}`}>
        <div className="pd-head">
          <p className="pd-brand">
            <Mark />
            colonyhub
          </p>
          {hasCover ? <Mark className="pd-hub" /> : sender}
        </div>
        <div className="pd-title">
          {hasCover ? warning : null}
          {intro ? <p>{intro}</p> : null}
          <h1 className={title.length > 70 ? 'pd-long' : undefined}>{title}</h1>
          <PrintFacts facts={facts} />
        </div>
        {hasCover ? sender : null}
      </header>
      <div className="pd-body">
        {warning}
        {children}
        {letterhead.footer ? <footer className="pd-foot pd-lines">{letterhead.footer}</footer> : null}
      </div>
    </article>
  );
}

const Mark = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 100 100" aria-hidden="true">
    <use href="#hub-mark" />
  </svg>
);

function Sender({ letterhead: { legalName, address, email, phone, taxId }, locale }: { letterhead: Letterhead; locale: ClientLocale }) {
  if (!legalName && !address && !email && !phone && !taxId) return null;
  return (
    <div className="pd-sender">
      {legalName ? <p className="pd-strong">{legalName}</p> : null}
      {address ? <p className="pd-lines">{address}</p> : null}
      {email ? <p>{email}</p> : null}
      {phone ? <p>{phone}</p> : null}
      {taxId ? (
        <p>
          {TAX_ID[locale]} {taxId}
        </p>
      ) : null}
    </div>
  );
}

/** A heading that stays with what follows it. */
export function PrintSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="pd-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function PrintFacts({ facts }: { facts: DocumentFact[] }) {
  return (
    <dl className="pd-facts">
      {facts.map(({ term, text }) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The amounts that matter most, large. */
export function PrintTotals({ totals }: { totals: DocumentRow[] }) {
  return (
    <dl className="pd-totals">
      {totals.map(({ title, detail, value }) => (
        <div key={title}>
          <dt>{title}</dt>
          <dd>
            <strong>{value}</strong>
            {detail ? <span>{detail}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The names of the columns are repeated on every page that the table reaches. */
export function PrintTable({
  columns: [title, value],
  rows,
  total,
}: {
  columns: [string, string];
  rows: DocumentRow[];
  total?: DocumentRow;
}) {
  return (
    <table className="pd-table">
      <thead>
        <tr>
          <th scope="col">{title}</th>
          <th scope="col">{value}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <Row key={index} {...row} />
        ))}
      </tbody>
      {total ? (
        <tbody className="pd-sum">
          <Row {...total} />
        </tbody>
      ) : null}
    </table>
  );
}

const Row = ({ title, detail, value }: DocumentRow) => (
  <tr>
    <td>
      {title}
      {detail ? <span className="pd-detail">{detail}</span> : null}
    </td>
    <td>{value}</td>
  </tr>
);

export const PrintList = ({ items }: { items: string[] }) => (
  <ul className="pd-list">
    {items.map((item, index) => (
      <li key={index}>{item}</li>
    ))}
  </ul>
);
