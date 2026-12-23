import { randomUuid } from '@colonyhub/content/business';
import { readBusiness, type Answer } from '../shared';
import { packRows } from './draft-form';
import type { Published } from './units-change';

/** What the site publishes for these units. The server works it out from the texts of the service pages. */
export const readPublished = (units: readonly string[], locale: string): Promise<Answer<Published>> =>
  readBusiness<Published>('/api/business/proposals/scope', { filters: { units: units.join(','), locale } });

/** As rows of a new draft. */
export const rowsFrom = ({ scope, exclusions }: Published) => ({
  scope: packRows(scope.map(({ unit, text }) => ({ id: randomUuid(), unit, text }))),
  exclusions: packRows(exclusions.map((text) => ({ id: randomUuid(), text }))),
});
