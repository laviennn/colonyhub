import { existsSync } from 'node:fs';
import { expect, test } from 'vitest';
import { BANK_NAMES, bankLogoOf } from '../bank-logos';

const nameOf = (typed: string) => bankLogoOf(typed)?.name ?? null;

test.each([
  ['BCA', 'BCA'],
  ['bank bca', 'BCA'],
  ['PT Bank Central Asia Tbk', 'BCA'],
  ['Bank Central Asia (BCA)', 'BCA'],
  ['BCA KCP Sudirman', 'BCA'],
  ['BCA - KCU Bandung', 'BCA'],
  ['BCA Syariah', 'BCA Syariah'],
  ['blu by BCA Digital', 'blu by BCA Digital'],
  ['PT Bank Mandiri (Persero) Tbk', 'Bank Mandiri'],
  ['Bank Negara Indonesia', 'BNI'],
  ['Bank Rakyat Indonesia', 'BRI'],
  ['bank syariah indonesia', 'BSI'],
  ['Bank DKI', 'Bank Jakarta'],
])('%s has the logo of %s', (typed, name) => {
  expect(nameOf(typed)).toBe(name);
});

test.each(['', 'Bank', 'Bank Contoh', 'Mandiri Taspen', 'Bank Mega Syariah', 'Bank Indonesia', 'BRI Agro', 'Mandiri (Taspen)', 'BCA / BNI'])(
  '"%s" gets no logo of another bank',
  (typed) => {
    expect(nameOf(typed)).toBeNull();
  },
);

test('every bank has its own name and file', () => {
  for (const name of BANK_NAMES) {
    expect(nameOf(name)).toBe(name);
    expect(existsSync(`${process.cwd()}/public${bankLogoOf(name)!.src}`), name).toBe(true);
  }
});
