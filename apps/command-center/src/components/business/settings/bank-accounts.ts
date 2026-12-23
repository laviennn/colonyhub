import type { BankAccount } from '@colonyhub/content/business';

/** A form holds lists of text, so every account is one text. */
export const accountsToText = (accounts: readonly BankAccount[]): string[] =>
  accounts.map(({ bank, number, holder }) => JSON.stringify([bank, number, holder]));

export const textToAccounts = (texts: readonly string[]): BankAccount[] =>
  texts.map((text) => {
    const [bank = '', number = '', holder = ''] = JSON.parse(text) as string[];
    return { bank, number, holder };
  });

export const accountLabel = ({ bank, number, holder }: BankAccount) => `${bank} ${number}, atas nama ${holder}`;

/** Without `from` it is new, without `to` it is gone. */
export type BankAccountChange = { from: BankAccount | null; to: BankAccount | null };

type Placed = { account: BankAccount; index: number };
/** From sure to likely: what makes two different rows the same account before and after a change. */
const SAME: ((a: Placed, b: Placed) => boolean)[] = [
  (a, b) => a.account.bank === b.account.bank && a.account.number === b.account.number,
  (a, b) => a.account.number === b.account.number,
  (a, b) => a.account.bank === b.account.bank && a.account.holder === b.account.holder,
  (a, b) => a.index === b.index,
];

/** What the person who saves has to check. The order of the accounts does not count. */
export function bankAccountChanges(
  before: readonly BankAccount[],
  after: readonly BankAccount[],
): BankAccountChange[] {
  const place = (account: BankAccount, index: number): Placed => ({ account, index });
  const old = before.map(place);
  const added = after.map(place);
  /** Takes the first pair out of both lists that belongs together. */
  const pairUp = (isPair: (a: Placed, b: Placed) => boolean, onPair: (a: Placed, b: Placed) => void) => {
    for (const next of [...added]) {
      const match = old.find((candidate) => isPair(candidate, next));
      if (!match) continue;
      old.splice(old.indexOf(match), 1);
      added.splice(added.indexOf(next), 1);
      onPair(match, next);
    }
  };

  const changes: BankAccountChange[] = [];
  pairUp((a, b) => accountLabel(a.account) === accountLabel(b.account), () => {});
  for (const isSame of SAME) {
    pairUp(isSame, (from, to) => changes.push({ from: from.account, to: to.account }));
  }
  return [
    ...changes,
    ...added.map(({ account }) => ({ from: null, to: account })),
    ...old.map(({ account }) => ({ from: account, to: null })),
  ];
}
