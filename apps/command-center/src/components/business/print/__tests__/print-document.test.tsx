import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { letterheadOf } from '../letterhead';
import { PrintDocument, PrintTable } from '../PrintDocument';

const draw = (locale: 'en' | 'id', props: { hasCover?: boolean; mark?: string } = {}) =>
  renderToStaticMarkup(
    <PrintDocument name="Contoh 1" locale={locale} letterhead={letterheadOf(null, locale).letterhead} title="Judul" facts={[]} {...props}>
      <p>Isi</p>
    </PrintDocument>,
  );

it('prints only the name of the brand when the profile is empty', () => {
  const text = draw('id')
    .replace(/<style>.*?<\/style>/g, '')
    .replace(/<[^>]*>/g, '|');
  expect(text.split('|').filter(Boolean)).toEqual(['colonyhub', 'Judul', 'Isi']);
  expect(draw('en')).toContain('<article class="pd" lang="en">');
});

it('repeats what the columns are, and has the total outside the rows that can move', () => {
  const row = { title: 'Desain', detail: null, value: 'Rp1' };
  const html = renderToStaticMarkup(<PrintTable columns={['Biaya', 'Amount']} rows={[row]} total={{ ...row, title: 'Total' }} />);
  expect(html).toMatch(/^<table class="pd-table"><thead><tr><th scope="col">Biaya<\/th><th scope="col">Amount<\/th>/);
  // A tfoot would be repeated on every page, and so look like the total of that page.
  expect(html).not.toContain('tfoot');
  expect(html.match(/<tbody/g)).toHaveLength(2);
});

it('says on the cover and on the page after it that a document is not valid', () => {
  const marks = (html: string) => html.match(/class="pd-mark"/g)?.length ?? 0;
  expect(marks(draw('id', { mark: 'Dibatalkan', hasCover: true }))).toBe(2);
  expect(marks(draw('id', { mark: 'Dibatalkan' }))).toBe(1);
  expect(marks(draw('id', { hasCover: true }))).toBe(0);
});
