import { expect, it } from 'vitest';
import { printMark } from '../print-mark';

const now = new Date('2027-01-31T10:00:00+07:00');
const sent = { status: 'terkirim', currentVersion: 1 } as const;
const version = { versionNo: 1, decision: null, expiresAt: new Date('2027-01-31T23:59:59.999+07:00') } as const;
const later = new Date('2027-02-01T00:00:00+07:00');

it('has no mark while the client can still say yes, or has said so', () => {
  expect(printMark(sent, version, now)).toBeNull();
  expect(printMark(sent, version, version.expiresAt)).toBeNull();
  expect(printMark({ ...sent, status: 'revisi' }, { ...version, decision: 'revisi' }, now)).toBeNull();
  // An approval does not lapse with the last day to answer.
  expect(printMark({ ...sent, status: 'disetujui' }, { ...version, decision: 'setuju' }, later)).toBeNull();
});

it('marks what has lapsed, whether the daily job has run or not', () => {
  expect(printMark(sent, version, later)).toBe('kedaluwarsa');
  expect(printMark({ ...sent, status: 'kedaluwarsa' }, version, later)).toBe('kedaluwarsa');
  expect(printMark({ ...sent, status: 'revisi' }, { ...version, decision: 'revisi' }, later)).toBe('kedaluwarsa');
});

it('goes by the version and not only by the status, which a new draft changes', () => {
  expect(printMark({ ...sent, status: 'ditolak' }, { ...version, decision: 'tolak' }, now)).toBe('ditolak');
  expect(printMark({ ...sent, status: 'draft' }, { ...version, decision: 'tolak' }, now)).toBe('ditolak');
  expect(printMark({ ...sent, status: 'draft' }, version, later)).toBe('kedaluwarsa');
});

it('says the strongest thing when more than one is true', () => {
  const declined = { ...version, decision: 'tolak' } as const;
  expect(printMark({ status: 'dibatalkan', currentVersion: 2 }, declined, later)).toBe('dibatalkan');
  expect(printMark({ status: 'terkirim', currentVersion: 2 }, declined, later)).toBe('diganti');
  expect(printMark({ status: 'ditolak', currentVersion: 1 }, declined, later)).toBe('ditolak');
});
