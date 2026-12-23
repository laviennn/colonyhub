import { describe, expect, it } from 'vitest';
import { clientDate, clientMoment } from '../business';

describe('dates on the pages for clients', () => {
  it('writes a business date in the language of the client', () => {
    expect(clientDate('2027-01-05', 'en')).toBe('5 January 2027');
    expect(clientDate('2027-01-05', 'id')).toBe('5 Januari 2027');
  });

  it('writes a moment in Jakarta and names the zone', () => {
    // Past midnight in Jakarta, still the day before in UTC.
    const moment = new Date('2026-12-31T17:05:00Z');
    expect(clientMoment(moment, 'en')).toBe('1 January 2027 at 00:05 (Jakarta time, WIB)');
    expect(clientMoment(moment, 'id')).toBe('1 Januari 2027 pukul 00.05 WIB');
  });
});
