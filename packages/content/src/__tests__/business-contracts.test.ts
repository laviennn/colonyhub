import { describe, expect, it } from 'vitest';
import { COLONY_UNITS } from '../services';
import {
  LEAD_SOURCES,
  MODEL_UNITS,
  UNIT_SLUGS,
  allocateProRata,
  clampDay,
  daysBetween,
  endOfDayJakarta,
  formatRupiah,
  httpsUrlSchema,
  isoDateSchema,
  operationIdSchema,
  parseRupiah,
  periodOf,
  periodRange,
  periodSchema,
  rupiahSchema,
  shiftDate,
  shiftPeriod,
  todayJakarta,
} from '../business';

describe('business dates', () => {
  it('takes today from Jakarta, not from UTC', () => {
    expect(todayJakarta(new Date('2027-01-31T17:30:00Z'))).toBe('2027-02-01');
    expect(todayJakarta(new Date('2027-01-31T17:00:00Z'))).toBe('2027-02-01');
    expect(todayJakarta(new Date('2027-01-31T16:59:59Z'))).toBe('2027-01-31');
    expect(todayJakarta()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('moves between months and years', () => {
    expect(periodOf('2027-02-28')).toBe('2027-02');
    expect(shiftPeriod('2027-01', -1)).toBe('2026-12');
    expect(shiftPeriod('2026-12', 1)).toBe('2027-01');
    expect(shiftPeriod('2027-05', 0)).toBe('2027-05');
    expect(shiftPeriod('2027-03', -27)).toBe('2024-12');
    expect(shiftPeriod('2027-03', 22)).toBe('2029-01');
  });

  it('moves a date by days or months, and counts the days between two', () => {
    expect(shiftDate('2026-12-31', { days: 1 })).toBe('2027-01-01');
    expect(shiftDate('2028-03-01', { days: -1 })).toBe('2028-02-29');
    expect(shiftDate('2026-12-23', { months: -12 })).toBe('2025-12-23');
    expect(shiftDate('2028-02-29', { months: -12 })).toBe('2027-02-28');
    expect(shiftDate('2027-01-31', { months: 1 })).toBe('2027-02-28');
    expect(daysBetween('2026-12-23', '2027-01-08')).toBe(16);
    expect(daysBetween('2026-12-23', '2026-12-21')).toBe(-2);
    expect(() => shiftDate('2027-02-30', { days: 1 })).toThrow(RangeError);
  });

  it('knows how long each month is', () => {
    expect(clampDay('2027-02', 31)).toBe('2027-02-28');
    expect(clampDay('2028-02', 31)).toBe('2028-02-29');
    expect(clampDay('2027-04', 31)).toBe('2027-04-30');
    expect(clampDay('2027-01', 5)).toBe('2027-01-05');
    expect(periodRange('2028-02')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(periodRange('2026-12')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });

  it('refuses a day that is not a whole number from 1', () => {
    for (const bad of [1.5, 0, -1, 30.5, Number.NaN, Infinity]) {
      expect(() => clampDay('2027-02', bad), String(bad)).toThrow(RangeError);
    }
  });

  it('ends a day at midnight in Jakarta', () => {
    const end = endOfDayJakarta('2027-01-31');
    expect(end.toISOString()).toBe('2027-01-31T16:59:59.999Z');
    expect(todayJakarta(end)).toBe('2027-01-31');
    expect(todayJakarta(new Date(end.getTime() + 1))).toBe('2027-02-01');
  });

  it('refuses text that is not a real date or month', () => {
    for (const bad of ['2027-02-29', '2027-13-01', '2027-1-1', '27-01-01', '2027-01-01T00:00:00Z', '']) {
      expect(isoDateSchema.safeParse(bad).success, bad).toBe(false);
      expect(() => periodOf(bad), bad).toThrow(RangeError);
      expect(() => endOfDayJakarta(bad), bad).toThrow(RangeError);
    }
    expect(isoDateSchema.parse('2028-02-29')).toBe('2028-02-29');
    for (const bad of ['2027-00', '2027-13', '2027-1', '2027-01-01', '']) {
      expect(periodSchema.safeParse(bad).success, bad).toBe(false);
      expect(() => shiftPeriod(bad, 1), bad).toThrow(RangeError);
      expect(() => periodRange(bad), bad).toThrow(RangeError);
    }
    expect(periodSchema.parse('2027-12')).toBe('2027-12');
  });

  it('accepts dates and months from 2000 to 2100, so a mistyped year is noticed', () => {
    for (const good of ['2000-01-01', '2100-12-31']) expect(isoDateSchema.parse(good)).toBe(good);
    for (const bad of ['0000-01-01', '0202-01-08', '1999-12-31', '2101-01-01', '9999-12-31']) {
      expect(isoDateSchema.safeParse(bad).success, bad).toBe(false);
      expect(periodSchema.safeParse(bad.slice(0, 7)).success, bad).toBe(false);
    }
  });
});

describe('business lists', () => {
  it('uses the service slugs of the public site as units', () => {
    expect([...UNIT_SLUGS].sort()).toEqual(COLONY_UNITS.map((unit) => unit.slug).sort());
  });

  it('gives each model the units the public site promises', () => {
    expect(MODEL_UNITS.seed).toEqual(['strategy', 'creative', 'web-development']);
    expect(MODEL_UNITS.grow).toEqual(['growth', 'social', 'data-analytics']);
    expect(MODEL_UNITS.scale).toEqual(UNIT_SLUGS);
  });

  it('lists where a lead came from, without the incoming channels', () => {
    expect(LEAD_SOURCES).toEqual(['instagram', 'artikel', 'iklan', 'referensi', 'pencarian', 'lainnya']);
  });
});

describe('httpsUrlSchema', () => {
  it('accepts https addresses', () => {
    expect(httpsUrlSchema.parse(' https://contoh.test/a?b=1#c ')).toBe('https://contoh.test/a?b=1#c');
    const longest = `https://contoh.test/${'a'.repeat(2048 - 'https://contoh.test/'.length)}`;
    expect(httpsUrlSchema.safeParse(longest).success).toBe(true);
    expect(httpsUrlSchema.safeParse(`${longest}a`).success).toBe(false);
  });

  it('refuses everything else', () => {
    for (const bad of [
      '',
      'contoh.test',
      'http://contoh.test',
      'javascript:alert(1)',
      'java\nscript:alert(1)',
      'data:text/html,x',
      '//contoh.test',
      'https:contoh.test',
      'https://',
      'https://user:rahasia@contoh.test',
      'https://user@contoh.test',
      'https://contoh.test/a b',
      'https://contoh\n.test',
    ]) {
      expect(httpsUrlSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe('operationIdSchema', () => {
  it('takes 8 to 80 safe characters', () => {
    for (const good of ['a'.repeat(8), 'A-b_9'.repeat(16)]) expect(operationIdSchema.safeParse(good).success).toBe(true);
    for (const bad of ['a'.repeat(7), 'a'.repeat(81), 'spasi tidak', 'titik.titik', 'abcdefgh\n']) {
      expect(operationIdSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe('rupiah', () => {
  it('accepts whole amounts up to one trillion', () => {
    for (const good of [0, 1, 1_000_000_000_000]) expect(rupiahSchema.parse(good)).toBe(good);
    for (const bad of [-1, 1.5, 1_000_000_000_001, Number.NaN, Infinity, '1000', null]) {
      expect(rupiahSchema.safeParse(bad).success, String(bad)).toBe(false);
    }
  });

  it('formats amounts the way the screens show them', () => {
    expect(formatRupiah(0)).toBe('Rp0');
    expect(formatRupiah(-0)).toBe('Rp0');
    expect(formatRupiah(999)).toBe('Rp999');
    expect(formatRupiah(12_300_000)).toBe('Rp12.300.000');
    expect(formatRupiah(1_000_000_000_000)).toBe('Rp1.000.000.000.000');
    expect(formatRupiah(-1_500_000)).toBe('−Rp1.500.000');
    expect(() => formatRupiah(1.5)).toThrow(RangeError);
  });

  it('reads what people type, and refuses anything ambiguous', () => {
    expect(parseRupiah('Rp 1.500.000')).toBe(1_500_000);
    expect(parseRupiah('1500000')).toBe(1_500_000);
    expect(parseRupiah(' rp1.500 ')).toBe(1_500);
    expect(parseRupiah('0')).toBe(0);
    expect(parseRupiah('100.000')).toBe(100_000);
    for (const bad of ['0.500', '00.500', '012.500', '0.000', 'Rp0.500', '1.500,50', '1,500,000', '1.5', '-1', '1,5 juta', '', 'Rp', '1.5000', '1500.000', '1e6', '9'.repeat(20)]) {
      expect(parseRupiah(bad), bad).toBeNull();
    }
  });

  it('reads back its own format', () => {
    for (const amount of [0, 7, 1_000, 12_300_000, 1_000_000_000_000]) {
      expect(parseRupiah(formatRupiah(amount))).toBe(amount);
    }
  });
});

describe('allocateProRata', () => {
  it('splits an amount by what is left', () => {
    expect(allocateProRata([100, 100, 100], 100)).toEqual([34, 33, 33]);
    expect(allocateProRata([5_000_000, 3_000_000], 4_000_000)).toEqual([2_500_000, 1_500_000]);
    expect(allocateProRata([100, 0, 50], 150)).toEqual([100, 0, 50]);
    expect(allocateProRata([9_000_000_000, 1], 9_000_000_000)).toEqual([8_999_999_999, 1]);
    expect(allocateProRata([10, 20], 0)).toEqual([0, 0]);
    expect(allocateProRata([], 0)).toEqual([]);
    expect(allocateProRata([0, 0], 0)).toEqual([0, 0]);
  });

  it('refuses an amount it cannot place', () => {
    expect(() => allocateProRata([100], 101)).toThrow(RangeError);
    expect(() => allocateProRata([], 1)).toThrow(RangeError);
    for (const [remaining, amount] of [[[100], -1], [[100], 1.5], [[100, -1], 10], [[1.5], 1], [[Number.NaN], 0]] as const) {
      expect(() => allocateProRata(remaining, amount)).toThrow(RangeError);
    }
  });

  it('always adds up and never exceeds a line, over 1,000 random cases', () => {
    // Fixed seed (mulberry32), so a failure can be repeated.
    let state = 20270101;
    const random = () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const upTo = (max: number) => Math.floor(random() * (max + 1));

    for (let i = 0; i < 1_000; i += 1) {
      const scale = 10 ** upTo(12);
      const remaining = Array.from({ length: 1 + upTo(11) }, () => (random() < 0.2 ? 0 : upTo(scale)));
      const total = remaining.reduce((sum, value) => sum + value, 0);
      const amount = random() < 0.1 ? total : upTo(total);
      const parts = allocateProRata(remaining, amount);
      const context = JSON.stringify({ remaining, amount, parts });
      expect(parts.length, context).toBe(remaining.length);
      expect(parts.reduce((sum, value) => sum + value, 0), context).toBe(amount);
      parts.forEach((part, index) => {
        expect(Number.isSafeInteger(part) && part >= 0 && part <= remaining[index]!, context).toBe(true);
      });
    }
  });
});
