import { compareAmounts } from '@colonyhub/content/business';
import { expect, it } from 'vitest';
import { chartTop, comparisonText, shortAmount } from '../figures';
import { AMOUNT_HELP, changeLine, EMPTY_LINE, lineIssues, packLines, toLines, totalsOfLines } from '../lines';
import { breakdownHref, financeHref, readFinanceParams } from '../params';

const CLIENT = '0b7f3f0e-5a35-4a8e-9f6b-2f6f0a4f7c11';

it('reads the address, and leaves out what is unknown', () => {
  expect(readFinanceParams({}, '2027-03')).toMatchObject({ bulan: '2027-03', rincian: 'unit', daftar: 'invoice' });
  expect(readFinanceParams({ bulan: '2027-04' }, '2027-03').bulan).toBe('2027-03');
  expect(readFinanceParams({ bulan: ['2027-01', '2027-02'], klien: 'x', status: 'y' }, '2027-03')).toMatchObject({
    bulan: '2027-03',
    klien: undefined,
    status: undefined,
  });
  const params = readFinanceParams({ bulan: '2027-02', klien: CLIENT, daftar: 'pengeluaran', dana: 'titipan' }, '2027-03');
  expect(financeHref(params)).toBe(`/finance?bulan=2027-02&rincian=unit&daftar=pengeluaran&klien=${CLIENT}&dana=titipan`);
});

it('leads from a row of the breakdown to what is behind it, without older filters', () => {
  const params = readFinanceParams({ bulan: '2027-02', rincian: 'asal', status: 'lunas' }, '2027-03');
  expect(breakdownHref(params, 'artikel')).toBe('/finance?bulan=2027-02&rincian=asal&daftar=invoice&dari=pemasukan&asal=artikel#daftar');
  expect(breakdownHref({ ...params, rincian: 'kategori' }, 'tools')).toBe(
    '/finance?bulan=2027-02&rincian=kategori&daftar=pengeluaran&kategori=tools&dana=bisnis#daftar',
  );
});

it('writes a difference with a word, a sign and a percentage where there is one', () => {
  expect(comparisonText(compareAmounts(12_300_000, 10_000_000), '2027-01')).toEqual({
    amount: 'Naik +Rp2.300.000',
    detail: '+23,0% dari Jan',
  });
  expect(comparisonText(compareAmounts(500_000, 2_000_000), '2027-01')).toEqual({
    amount: 'Turun −Rp1.500.000',
    detail: '−75,0% dari Jan',
  });
  expect(comparisonText(compareAmounts(500_000, 0), '2027-01').detail).toBe('dari Jan');
  expect(comparisonText(compareAmounts(0, 0), '2027-01').amount).toBe('Tetap');
});

it('gives the chart a round top that every bar fits under', () => {
  expect([0, 12_300_000, 20_000_000, 9_999_999_999].map((value) => chartTop([value]))).toEqual([
    1_000_000, 20_000_000, 20_000_000, 10_000_000_000,
  ]);
  expect([0, 500_000, 2_500_000, 10_000_000_000].map(shortAmount)).toEqual(['0', '500 rb', '2,5 jt', '10 M']);
});

it('keeps the lines as they are, and names every field that cannot be read', () => {
  const line = { kind: 'jasa', unit: 'creative', description: 'Logo', quantity: 2, unitPrice: 1_500_000, discount: 0 } as const;
  const texts = packLines([line]);
  expect(toLines(texts)).toEqual([line]);
  expect(totalsOfLines(texts)).toEqual({ service: 3_000_000, passthrough: 0, total: 3_000_000 });
  const wrong = changeLine(texts, 'baris-1', { unitPrice: '1,5jt' });
  expect(lineIssues(wrong)).toEqual({ 'lines.0.unitPrice': AMOUNT_HELP });
  expect(totalsOfLines(wrong)).toBeNull();
  expect(Object.keys(lineIssues([JSON.stringify(EMPTY_LINE)]))).toEqual(['lines.0.description', 'lines.0.unit']);
});
