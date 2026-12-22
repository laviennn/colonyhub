import postgres from 'postgres';
import { isLocalDatabase, MIGRATIONS_DIR, readConnectionTarget, runMigrations } from '../migrate';

/** Tests drop the whole schema, so they may only touch a local database whose name ends in _test. */
export function assertDisposableDatabase(databaseUrl: string): void {
  if (!isLocalDatabase(databaseUrl) || !readConnectionTarget(databaseUrl).database.endsWith('_test')) {
    throw new Error('Tests need a database on localhost whose name ends in _test.');
  }
}

export async function dropBusinessTestSchema(databaseUrl: string): Promise<void> {
  assertDisposableDatabase(databaseUrl);
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  } finally {
    await sql.end();
  }
}

export async function resetBusinessTestDatabase(databaseUrl: string): Promise<void> {
  await dropBusinessTestSchema(databaseUrl);
  await runMigrations({ databaseUrl, dir: MIGRATIONS_DIR });
}
