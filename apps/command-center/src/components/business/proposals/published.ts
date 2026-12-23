import {
  randomUuid,
  withoutHandledExclusions,
  type PublishedScope,
  type UnitSlug,
} from '@colonyhub/content/business';
import { readBusiness, type Answer } from '../shared';
import { packRows, rowsOf, type EditorValues } from './draft-form';

/** What the site publishes for these units. The server works it out from the texts of the service pages. */
export const readPublished = (units: readonly string[], locale: string): Promise<Answer<PublishedScope>> =>
  readBusiness<PublishedScope>('/api/business/proposals/scope', { filters: { units: units.join(','), locale } });

type Scope = Pick<EditorValues, 'headings' | 'scope' | 'exclusions'>;

/**
 * Adds what the site publishes below what is there. Nothing that was typed changes. A row that is in the
 * scope already does not come twice, and neither does an exclusion that a heading takes care of.
 */
export function addPublished(values: Scope, published: PublishedScope, newId: () => string = randomUuid): Scope {
  const present = new Set(rowsOf('scope', values.scope).map(({ text }) => text));
  const added = published.headings
    .map((heading) => ({ ...heading, id: newId(), rows: heading.rows.filter((text) => !present.has(text)) }))
    .filter(({ rows }) => rows.length > 0);
  const headings = [...values.headings, ...packRows(added.map(({ id, title, unit }) => ({ id, title, unit })))];
  const units = rowsOf('headings', headings).flatMap(({ unit }) => (unit ? [unit as UnitSlug] : []));
  const excluded = rowsOf('exclusions', values.exclusions).map(({ text }) => text);
  const exclusions = withoutHandledExclusions(
    published.exclusions.filter((text) => !excluded.includes(text)).map((text) => ({ id: newId(), text })),
    units,
  );
  return {
    headings,
    scope: [
      ...values.scope,
      ...packRows(added.flatMap(({ id, rows }) => rows.map((text) => ({ id: newId(), headingId: id, text })))),
    ],
    exclusions: [...values.exclusions, ...packRows(exclusions)],
  };
}
