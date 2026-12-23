import { expect, it } from 'vitest';
import { rupiahText, rupiahValue } from '../rupiah-input';

it('shows a stored amount the way it can be read back', () => {
  expect(rupiahText(1_500_000)).toBe('1.500.000');
  expect(rupiahValue(rupiahText(1_500_000))).toBe(1_500_000);
  expect(rupiahText(null)).toBe('');
});

it('keeps a text that is no clear amount, so it is refused and not lost', () => {
  expect(rupiahValue('  ')).toBeNull();
  expect(rupiahValue('Rp 250.000')).toBe(250_000);
  expect(rupiahValue('1,5 juta')).toBe('1,5 juta');
});
