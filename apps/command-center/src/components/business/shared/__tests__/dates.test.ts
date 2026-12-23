import { expect, it } from 'vitest';
import { dueState, formatDate, formatDay, formatMoment, formatPeriod } from '../dates';

const today = '2026-12-23';

it('writes dates with the day first', () => {
  expect(formatDate('2027-01-08')).toBe('8 January 2027');
  expect(formatDay('2027-01-08', today)).toBe('Fri, 8 Jan');
  expect(formatDay('2026-12-31', today)).toBe('Thu, 31 Dec');
  expect(formatPeriod('2026-10')).toBe('October 2026');
});

it('adds the year once the day alone could be misread', () => {
  expect(formatDay('2027-12-22', today)).toBe('Wed, 22 Dec 2027');
  expect(formatDay('2025-12-24', today)).toBe('Wed, 24 Dec 2025');
});

it('says in words how a follow-up stands', () => {
  expect(dueState('2026-12-21', today)).toEqual({ state: 'late', text: '2 days overdue' });
  expect(dueState(today, today)).toEqual({ state: 'today', text: 'today' });
  expect(dueState('2026-12-24', today)).toEqual({ state: 'later', text: 'tomorrow' });
  expect(dueState('2027-01-08', today)).toEqual({ state: 'later', text: 'Fri, 8 Jan' });
  expect(dueState(null, today)).toEqual({ state: 'none', text: 'No date yet' });
});

it('writes a moment in Jakarta time, wherever the reader is', () => {
  expect(formatMoment('2026-12-23T07:05:00.000Z')).toBe('23 December 2026 at 14:05 WIB');
  expect(formatMoment('2026-12-31T17:30:00.000Z')).toBe('1 January 2027 at 00:30 WIB');
});
