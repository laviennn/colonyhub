import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertDisposableDatabase, dropBusinessTestSchema, resetBusinessTestDatabase } from '../business/testing';
import { MIGRATIONS_DIR, runMigrations } from '../migrate';
import * as schema from '../schema';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';

describe.skipIf(!databaseUrl)('migration 0005', () => {
  let sql: postgres.Sql;

  const withoutRls = async () =>
    (
      await sql<{ relname: string }[]>`
        SELECT relname FROM pg_class
        WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT relrowsecurity`
    ).map((row) => row.relname);

  async function migrateTo0004(): Promise<void> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'colonyhub-migrations-'));
    try {
      for (const file of fs.readdirSync(MIGRATIONS_DIR).filter((name) => /^000[0-4]_.*\.sql$/.test(name))) {
        fs.copyFileSync(path.join(MIGRATIONS_DIR, file), path.join(dir, file));
      }
      await runMigrations({ databaseUrl, dir });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  beforeAll(() => {
    assertDisposableDatabase(databaseUrl);
    sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => {} });
  });
  beforeEach(() => dropBusinessTestSchema(databaseUrl));
  afterAll(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    await sql.end();
  });

  it('turns on row level security for every table, the migration ledger included', async () => {
    await runMigrations({ databaseUrl, dir: MIGRATIONS_DIR });
    expect(await withoutRls()).toEqual([]);
  });

  it('keeps a projects table that was created by hand, with its rows', async () => {
    await migrateTo0004();
    await sql.unsafe(`
      CREATE TABLE projects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text NOT NULL UNIQUE, title text NOT NULL,
        status publish_status NOT NULL DEFAULT 'draft', kind project_kind NOT NULL DEFAULT 'client',
        client_name text, year integer, summary text NOT NULL, hero_image_json jsonb, service_slugs jsonb,
        body_json jsonb, permissions_approved boolean NOT NULL DEFAULT false,
        featured boolean NOT NULL DEFAULT false, seo_json jsonb, published_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
      INSERT INTO projects (slug, title, summary) VALUES ('contoh', 'Contoh', 'Isi');`);
    await runMigrations({ databaseUrl, dir: MIGRATIONS_DIR });
    expect((await sql`SELECT slug FROM projects`).map((row) => row.slug)).toEqual(['contoh']);
    expect(await withoutRls()).toEqual([]);
  });

  it('keeps existing accounts active and accepts the statements of the previous deployment', async () => {
    await migrateTo0004();
    const oldStatements = async (email: string) => {
      const [user] = await sql`
        INSERT INTO users (email, password_hash, display_name) VALUES (${email}, 'scrypt:a:b', 'Contoh') RETURNING id`;
      await sql`
        INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (${user!.id}, ${email}, now() + interval '1 day')`;
    };
    await oldStatements('sebelum@contoh.test');
    await runMigrations({ databaseUrl, dir: MIGRATIONS_DIR });
    await oldStatements('sesudah@contoh.test');
    expect(
      [...(await sql`SELECT email, status, must_change_password FROM users ORDER BY email`)],
    ).toEqual([
      { email: 'sebelum@contoh.test', status: 'active', must_change_password: false },
      { email: 'sesudah@contoh.test', status: 'active', must_change_password: false },
    ]);
  });

  it('gives up quickly when a table is in use, and can be run again', async () => {
    await migrateTo0004();
    await sql.begin(async (tx) => {
      await tx`SELECT count(*) FROM users`;
      const started = Date.now();
      await expect(runMigrations({ databaseUrl, dir: MIGRATIONS_DIR })).rejects.toThrow(/lock timeout/);
      expect(Date.now() - started).toBeLessThan(5000);
    });
    const { applied } = await runMigrations({ databaseUrl, dir: MIGRATIONS_DIR });
    expect(applied[0]).toBe('0005_business_foundation.sql');
  }, 15_000);

  it('creates every table exactly as schema.ts describes it', async () => {
    await runMigrations({ databaseUrl, dir: MIGRATIONS_DIR });
    const rows = await sql<{ table_name: string; column_name: string; is_nullable: string }[]>`
      SELECT table_name, column_name, is_nullable FROM information_schema.columns WHERE table_schema = 'public'`;
    for (const table of Object.values(schema)) {
      if (!is(table, PgTable)) continue;
      const { name, columns } = getTableConfig(table);
      const expected = columns.map((c) => `${c.name} ${c.notNull ? 'required' : 'optional'}`).sort();
      const actual = rows
        .filter((row) => row.table_name === name)
        .map((row) => `${row.column_name} ${row.is_nullable === 'NO' ? 'required' : 'optional'}`)
        .sort();
      expect(actual, name).toEqual(expected);
    }
  });
});
