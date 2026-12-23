import { expect, it } from 'vitest';
import { groupRenewals } from '../renewal-groups';

const today = '2026-12-23';
const item = (expiresOn: string, status: 'aktif' | 'dihentikan' = 'aktif') => ({ expiresOn, status });

it('splits renewals by how soon they end, and keeps the order inside a group', () => {
  const items = [
    item('2026-11-01'),
    item('2026-12-22'),
    item(today),
    item('2027-01-22'),
    item('2027-01-23'),
    item('2026-01-01', 'dihentikan'),
  ];
  expect(groupRenewals(items, today).map(({ title, items: group }) => [title, group.map((r) => r.expiresOn)])).toEqual([
    ['Overdue', ['2026-11-01', '2026-12-22']],
    ['Next 30 days', [today, '2027-01-22']],
    ['Later', ['2027-01-23']],
    ['Stopped', ['2026-01-01']],
  ]);
});

it('leaves out a group without renewals', () => {
  expect(groupRenewals([item(today)], today)).toHaveLength(1);
  expect(groupRenewals([], today)).toEqual([]);
});
