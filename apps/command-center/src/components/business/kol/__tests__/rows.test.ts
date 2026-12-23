import { expect, it } from 'vitest';
import { accountRows, accountsOf } from '../rows';

it('reads a follower count as it is shown, and refuses one that is unclear', () => {
  const account = { platform: 'instagram', handle: 'contoh.id', followers: 1_212_400, followersAsOf: '2026-12-01' } as const;
  const [row] = accountRows([account]);
  expect(accountsOf([row!])).toEqual([account]);
  const read = (text: string) => accountsOf([row!.replace('1,212,400', text)])[0]!.followers;
  expect(['12.400', '12 400', '12400', '12.5', '12K'].map(read)).toEqual([12_400, 12_400, 12_400, '12.5', '12K']);
});
