import { describe, expect, it } from 'vitest';
import { attentionState, dueText, sortAttention, todayJakarta, withoutPrivateText } from '../business';

const TODAY = '2027-01-06';
const item = (dueOn: string) => ({ dueOn, state: attentionState(dueOn, TODAY) });

describe('attention items', () => {
  it('counts something as late from the next day in Jakarta', () => {
    expect(attentionState('2027-01-31', '2027-01-31')).toBe('hari_ini');
    expect(attentionState('2027-01-31', todayJakarta(new Date('2027-01-31T17:30:00Z')))).toBe('terlambat');
    expect(attentionState('2027-02-01', '2027-01-31')).toBe('mendatang');
  });

  it('puts the oldest late one first, then today, then the nearest', () => {
    const dates = ['2027-01-09', '2027-01-06', '2027-01-05', '2027-01-07', '2026-12-30'];
    const sorted = sortAttention(dates.map(item));
    expect(sorted.map(({ dueOn }) => dueOn)).toEqual(['2026-12-30', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-09']);
    expect(sorted.map((one) => dueText(one, TODAY))).toEqual(['Terlambat 7 hari', 'Terlambat 1 hari', 'Hari ini', 'Besok', '3 hari lagi']);
  });

  it.each([
    ['Budi 0812-3456-7890', 'Budi …'],
    ['WA +62 812 3456 7890 ya', 'WA … ya'],
    ['Toko budi@contoh.test', 'Toko …'],
    ['Website Rp 10.000.000', 'Website …'],
    ['Iklan 10 juta per bulan', 'Iklan … per bulan'],
    ['Paket 1.500.000', 'Paket …'],
    // These are fine.
    ['Invoice INV-2027-0001', 'Invoice INV-2027-0001'],
    ['Domain contoh.id habis', 'Domain contoh.id habis'],
    ['PT Contoh 88', 'PT Contoh 88'],
    ['Kampanye 2026-2027', 'Kampanye 2026-2027'],
  ])('takes private text out of %s', (typed, shown) => {
    expect(withoutPrivateText(typed)).toBe(shown);
  });
});
