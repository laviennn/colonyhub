import { expect, it } from 'vitest';
import { mergeLatest } from '../merge-latest';

const base = { name: 'Contoh', phone: '1', units: ['a'], note: '' };

it('keeps what the user typed and takes the rest from the latest record', () => {
  const mine = { ...base, phone: '2' };
  const latest = { ...base, name: 'Contoh Baru', phone: '3' };
  expect(mergeLatest(base, mine, latest)).toEqual({
    values: { ...base, name: 'Contoh Baru', phone: '2' },
    differences: [
      { name: 'name', latest: 'Contoh Baru', kept: null },
      { name: 'phone', latest: '3', kept: '2' },
    ],
  });
});

it('shows a field only the user changed, since that is what saving would store', () => {
  const { values, differences } = mergeLatest(base, { ...base, note: 'Catatan' }, { ...base, units: ['a', 'b'] });
  expect(values).toEqual({ ...base, note: 'Catatan', units: ['a', 'b'] });
  expect(differences).toEqual([
    { name: 'units', latest: ['a', 'b'], kept: null },
    { name: 'note', latest: '', kept: 'Catatan' },
  ]);
});

it('has nothing to show when both made the same change', () => {
  const same = { ...base, units: ['a', 'b'] };
  expect(mergeLatest(base, same, { ...base, units: ['a', 'b'] })).toEqual({ values: same, differences: [] });
});
