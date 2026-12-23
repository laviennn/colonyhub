import type { ReactNode } from 'react';
import type { ClientLocale, DocumentFact, DocumentRow } from '@colonyhub/content/business';
import { HubMarkDefs } from '@colonyhub/ui';
import { DocumentTitle } from './DocumentTitle';
import type { Letterhead } from './letterhead';
import { pageRules } from './page-rules';
import './print.css';

const TAX_ID: Record<ClientLocale, string> = { id: 'NPWP', en: 'Tax ID (NPWP)' };

/**
 * A document of colonyhub on A4: the letterhead, the content and the closing text. On paper it is the
 * only thing of the page that is left, see print.css. It is light in both themes.
 *
 * It does not know what it prints. A kind of document brings its content, built with the pieces below.
 * Everything here is drawn on the server, except the title of the page.
 */
export function PrintDocument({
  name,
  locale,
  letterhead: { legalName, address, email, phone, taxId, footer },
  children,
}: {
  /** What the browser calls the PDF, and what stands on every page. Never whom it is for. */
  name: string;
  locale: ClientLocale;
  letterhead: Letterhead;
  children: ReactNode;
}) {
  return (
    <article className="pd" lang={locale}>
      <DocumentTitle title={`${name} - colonyhub`} />
      <style dangerouslySetInnerHTML={{ __html: pageRules(name, locale) }} />
      <HubMarkDefs />
      <header className="pd-head">
        <p className="pd-brand">
          <svg aria-hidden="true">
            <use href="#hub-mark" />
          </svg>
          colonyhub
        </p>
        {legalName || address || email || phone || taxId ? (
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
        ) : null}
      </header>
      {children}
      {footer ? <footer className="pd-foot pd-lines">{footer}</footer> : null}
    </article>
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
