import { expect, it } from 'vitest';
import { appDatabaseUrl } from '../client';

it('uses the transaction pooler of Supabase, and leaves every other database as it is', () => {
  expect(appDatabaseUrl('postgresql://u.ref:p%40ss@aws-0-x.pooler.supabase.com:5432/postgres')).toBe(
    'postgresql://u.ref:p%40ss@aws-0-x.pooler.supabase.com:6543/postgres',
  );
  for (const url of ['postgres://localhost:5432/colonyhub_test', 'postgres://u:p@db.x.supabase.co:5432/postgres', 'not an address']) {
    expect(appDatabaseUrl(url)).toBe(url);
  }
});
