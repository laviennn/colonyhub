import { getTableConfig } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clientReports, publicSyncJobs, testimonials } from '../business/schema';
import { resetBusinessTestDatabase } from '../business/testing';
import { projects } from '../schema';
import { expectAsDescribed } from './as-described';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const TABLES = [clientReports, testimonials, publicSyncJobs];

describe.skipIf(!databaseUrl)('migration 0011', () => {
  let sql: postgres.Sql;
  beforeAll(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => {} });
  });
  afterAll(async () => {
    await sql.end();
    await resetBusinessTestDatabase(databaseUrl);
  });

  it('keeps a quote without consent from being received or published', async () => {
    const [client] = await sql`
      INSERT INTO clients (name, kind, first_source, last_activity_on)
      VALUES ('PT Contoh Satu', 'perusahaan', 'instagram', '2027-01-08') RETURNING id`;
    const add = (row: Record<string, unknown>) =>
      sql`INSERT INTO testimonials ${sql({ client_id: client!.id, locale: 'id', ...row } as Record<string, string>)}`;
    await add({});
    for (const status of ['diterima', 'terbit']) {
      await expect(add({ status, quote: 'x', person_name: 'Budi Contoh' })).rejects.toThrow(/testimonials_consent_check/);
    }
    await expect(add({ status: 'lain' })).rejects.toThrow(/testimonials_/);
  });

  it('turns on row level security and matches schema.ts', async () => {
    const names = TABLES.map((table) => getTableConfig(table).name);
    const rows = await sql`
      SELECT relname FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relrowsecurity AND relname IN ${sql(names)}`;
    expect(rows).toHaveLength(TABLES.length);
    for (const table of TABLES) await expectAsDescribed(sql, table);
    const added = await sql`
      SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'projects'`;
    expect(added.map(({ column_name }) => column_name).sort()).toEqual(
      getTableConfig(projects).columns.map(({ name }) => name).sort(),
    );
  });
});
