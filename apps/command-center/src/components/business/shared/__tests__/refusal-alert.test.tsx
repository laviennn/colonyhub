import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { refusal } from '../requests';
import { RefusalAlert } from '../states';

it.each([
  ['operation_reused', true],
  ['saved_only', true],
  ['offline', false],
  ['conflict', false],
])('%s offers to load the page again: %s', (code, offersReload) => {
  const html = renderToStaticMarkup(<RefusalAlert refusal={refusal(code, 'Pesan')} />);
  expect(html).toContain('Pesan');
  expect(html.includes('Muat ulang halaman')).toBe(offersReload);
});
