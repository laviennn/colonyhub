import postgres from 'postgres';
import { expect, it } from 'vitest';
import { poolerOptions } from '../client';

it('uses the transaction pooler of Supabase, and leaves every other database as it is', () => {
  const { options } = postgres('postgres://u:p@aws-0-x.pooler.supabase.com:5432/postgres', poolerOptions('postgres://u:p@aws-0-x.pooler.supabase.com:5432/postgres'));
  expect(options).toMatchObject({ port: [6543], prepare: false });
  expect(poolerOptions('postgres://localhost:5432/colonyhub_test')).toEqual({});
  expect(poolerOptions('postgres://u:p@db.x.supabase.co:5432/postgres')).toEqual({});
  expect(poolerOptions('not an address')).toEqual({});
});
