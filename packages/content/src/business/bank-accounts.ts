import type { BankAccount } from './profile';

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

/**
 * What the person who saves has to check. The order of the accounts does not count. The screen shows
 * these changes and the server asks for a confirmation when there are any, both with this function.
 */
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
  pairUp(
    ({ account: a }, { account: b }) => a.bank === b.bank && a.number === b.number && a.holder === b.holder,
    () => {},
  );
  for (const isSame of SAME) {
    pairUp(isSame, (from, to) => changes.push({ from: from.account, to: to.account }));
  }
  return [
    ...changes,
    ...added.map(({ account }) => ({ from: null, to: account })),
    ...old.map(({ account }) => ({ from: account, to: null })),
  ];
}
