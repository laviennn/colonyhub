import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetBusinessTestDatabase } from '../business/testing';
import { getPostgresDb } from '../client';
import { runSeed } from '../seed';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';

describe.skipIf(!databaseUrl)('runSeed (Postgres)', () => {
  const previousUrl = process.env.DATABASE_URL;
  let sql: postgres.Sql;

  beforeAll(() => {
    process.env.DATABASE_URL = databaseUrl;
    sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  });
  beforeEach(() => resetBusinessTestDatabase(databaseUrl));
  afterAll(async () => {
    await getPostgresDb().$client.end();
    await sql.end();
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
  });

  it('rencana host jauh hanya membuat satu akun superadmin', async () => {
    const plan = {
      accounts: 'initial',
      email: 'pemilik@contoh.test',
      password: 'sandi-contoh-panjang',
      referenceData: false,
    } as const;
    await runSeed(plan, () => {});
    await runSeed(plan, () => {});

    const rows = await sql`SELECT u.email, r.slug FROM users u JOIN roles r ON r.id = u.role_id`;
    expect(rows.map((r) => [r.email, r.slug])).toEqual([['pemilik@contoh.test', 'superadmin']]);
    for (const table of ['authors', 'categories', 'site_settings']) {
      expect(await sql`SELECT 1 FROM ${sql(table)}`, table).toHaveLength(0);
    }
  });

  it('rencana lokal membuat akun pengembangan dan data acuan', async () => {
    await runSeed({ accounts: 'development', referenceData: true }, () => {});
    expect((await sql`SELECT email FROM users ORDER BY email`).map((r) => r.email)).toEqual([
      'admin@colonyhub.local',
      'editor@colonyhub.local',
      'reviewer@colonyhub.local',
    ]);
    expect(await sql`SELECT slug FROM categories`).toHaveLength(5);
  });
});
