import { expect, it } from 'vitest';
import { accountsToText, bankAccountChanges, textToAccounts } from '../bank-accounts';

const account = (number: string, bank = 'Bank Contoh', holder = 'PT Contoh Satu') => ({ bank, number, holder });
const [A, B, C] = [account('1111111111'), account('2222222222', 'Bank Lain'), account('3333333333', 'Bank Ketiga')];

it('keeps accounts as they are in the texts of a form', () => {
  expect(textToAccounts(accountsToText([A, B]))).toEqual([A, B]);
  expect(accountsToText([{ holder: A.holder, number: A.number, bank: A.bank }])).toEqual(accountsToText([A]));
});

it('sees no change in the same accounts, whatever their order', () => {
  expect(bankAccountChanges([A, B], [A, B])).toEqual([]);
  expect(bankAccountChanges([A, B], [B, A])).toEqual([]);
  expect(bankAccountChanges([], [])).toEqual([]);
});

it('names what was added and what was removed', () => {
  expect(bankAccountChanges([], [A])).toEqual([{ from: null, to: A }]);
  expect(bankAccountChanges([A, B], [B])).toEqual([{ from: A, to: null }]);
  expect(bankAccountChanges([A], [B, A, C])).toEqual([
    { from: null, to: B },
    { from: null, to: C },
  ]);
});

it('puts the old and the new form of an account next to each other', () => {
  const [number, holder, bank] = [{ ...A, number: '1111111112' }, { ...B, holder: 'PT Contoh Dua' }, { ...C, bank: 'Bank Baru' }];
  expect(bankAccountChanges([A, B, C], [A, holder, C])).toEqual([{ from: B, to: holder }]);
  expect(bankAccountChanges([A, B, C], [number, B, C])).toEqual([{ from: A, to: number }]);
  // Also when a row before it is gone, so its place is another one.
  expect(bankAccountChanges([A, B, C], [B, bank])).toEqual([
    { from: C, to: bank },
    { from: A, to: null },
  ]);
  expect(bankAccountChanges([A, B], [A, C])).toEqual([{ from: B, to: C }]);
});

it('counts two equal accounts as two', () => {
  expect(bankAccountChanges([A], [A, A])).toEqual([{ from: null, to: A }]);
  expect(bankAccountChanges([A, A], [A])).toEqual([{ from: A, to: null }]);
});
