import { expect, it } from 'vitest';
import { dueState, formatDate, formatDay, formatMoment, formatPeriod } from '../dates';

const today = '2026-12-23';

it('writes dates the Indonesian way', () => {
  expect(formatDate('2027-01-08')).toBe('8 Januari 2027');
  expect(formatDay('2027-01-08', today)).toBe('Jum, 8 Jan');
  expect(formatDay('2026-12-31', today)).toBe('Kam, 31 Des');
  expect(formatPeriod('2026-10')).toBe('Oktober 2026');
});

it('adds the year once the day alone could be misread', () => {
  expect(formatDay('2027-12-22', today)).toBe('Rab, 22 Des 2027');
  expect(formatDay('2025-12-24', today)).toBe('Rab, 24 Des 2025');
});

it('says in words how a follow-up stands', () => {
  expect(dueState('2026-12-21', today)).toEqual({ state: 'late', text: 'Terlambat 2 hari' });
  expect(dueState(today, today)).toEqual({ state: 'today', text: 'hari ini' });
  expect(dueState('2026-12-24', today)).toEqual({ state: 'later', text: 'besok' });
  expect(dueState('2027-01-08', today)).toEqual({ state: 'later', text: 'Jum, 8 Jan' });
  expect(dueState(null, today)).toEqual({ state: 'none', text: 'Belum ada tanggal' });
});

it('writes a moment in Jakarta time, wherever the reader is', () => {
  expect(formatMoment('2026-12-23T07:05:00.000Z')).toBe('23 Desember 2026 pukul 14.05 WIB');
  expect(formatMoment('2026-12-31T17:30:00.000Z')).toBe('1 Januari 2027 pukul 00.30 WIB');
});
