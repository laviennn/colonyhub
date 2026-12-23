import { expect, it } from 'vitest';
import type { PublishedScope } from '@colonyhub/content/business';
import { packRows, rowsOf } from '../draft-form';
import { addPublished } from '../published';

const published: PublishedScope = {
  headings: [
    { title: 'Creative Unit', unit: 'creative', rows: ['Logo', 'Panduan'] },
    { title: 'Build Unit', unit: 'web-development', rows: ['Website'] },
  ],
  exclusions: ['Iklan (ditangani Growth Unit)', 'Foto'],
};
const counter = () => {
  let last = 0;
  return () => `new-${(last += 1)}`;
};

it('adds headings, rows and exclusions below what was typed', () => {
  const values = {
    headings: packRows([{ id: 'own', title: 'Milik saya', unit: 'growth' }]),
    scope: packRows([{ id: 'row', headingId: 'own', text: 'Logo' }]),
    exclusions: packRows([{ id: 'ex', text: 'Foto' }]),
  };
  const filled = addPublished(values, published, counter());
  expect(rowsOf('headings', filled.headings).map(({ title }) => title)).toEqual(['Milik saya', 'Creative Unit', 'Build Unit']);
  // The logo was in the scope already.
  expect(rowsOf('scope', filled.scope).map(({ text }) => text)).toEqual(['Logo', 'Panduan', 'Website']);
  const [, creative, build] = rowsOf('headings', filled.headings);
  expect(rowsOf('scope', filled.scope).map(({ headingId }) => headingId)).toEqual(['own', creative!.id, build!.id]);
  // Growth is part of it, and the photos were named already.
  expect(filled.exclusions).toEqual(values.exclusions);
});

it('adds nothing the second time', () => {
  const empty = { headings: [], scope: [], exclusions: [] };
  const once = addPublished(empty, published, counter());
  expect(rowsOf('exclusions', once.exclusions).map(({ text }) => text)).toEqual(published.exclusions);
  expect(addPublished(once, published)).toEqual(once);
});
