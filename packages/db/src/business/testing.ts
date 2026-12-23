import postgres from 'postgres';
import { MIGRATIONS_DIR, runMigrations } from '../migrate';
import { assertDisposableDatabase } from './disposable';

export { assertDisposableDatabase };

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
