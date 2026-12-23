import type { BankAccount } from '@colonyhub/content/business';

/** A form holds lists of text, so every account is one text. */
export const accountsToText = (accounts: readonly BankAccount[]): string[] =>
  accounts.map(({ bank, number, holder }) => JSON.stringify([bank, number, holder]));

export const textToAccounts = (texts: readonly string[]): BankAccount[] =>
  texts.map((text) => {
    const [bank = '', number = '', holder = ''] = JSON.parse(text) as string[];
    return { bank, number, holder };
  });

export const accountLabel = ({ bank, number, holder }: BankAccount) => `${bank} ${number}, account name ${holder}`;
