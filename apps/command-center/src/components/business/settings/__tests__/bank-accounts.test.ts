import { expect, it } from 'vitest';
import { accountsToText, textToAccounts } from '../bank-accounts';

const account = (number: string, bank = 'Bank Contoh', holder = 'PT Contoh Satu') => ({ bank, number, holder });
const [A, B] = [account('1111111111'), account('2222222222', 'Bank Lain')];

it('keeps accounts as they are in the texts of a form', () => {
  expect(textToAccounts(accountsToText([A, B]))).toEqual([A, B]);
  expect(accountsToText([{ holder: A.holder, number: A.number, bank: A.bank }])).toEqual(accountsToText([A]));
});
