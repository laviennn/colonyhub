import { COLONY_UNITS } from '@colonyhub/content';
import { expect, it } from 'vitest';
import { UNIT_LABELS } from '../labels';

it('calls the units what the public site calls them', () => {
  expect(UNIT_LABELS).toEqual(Object.fromEntries(COLONY_UNITS.map(({ slug, name }) => [slug, name])));
});
