import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertDisposableDatabase,
  dropBusinessTestSchema,
  resetBusinessTestDatabase,
} from '../business/testing';
import { MIGRATIONS_DIR, MigrationChecksumError, runMigrations } from '../migrate';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';

describe.skipIf(!databaseUrl)('runMigrations (Postgres)', () => {
  let sql: postgres.Sql;
  let dir: string;

  const write = (name: string, content: string) => fs.writeFileSync(path.join(dir, name), content);
  const recorded = async () =>
    (await sql<{ name: string }[]>`SELECT name FROM schema_migrations ORDER BY name`).map((r) => r.name);
  const tableExists = async (name: string) =>
    (await sql<{ found: boolean }[]>`SELECT to_regclass(${`public.${name}`}) IS NOT NULL AS found`)[0]!
      .found;

  beforeAll(() => {
    assertDisposableDatabase(databaseUrl);
    sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  });

  beforeEach(async () => {
    await dropBusinessTestSchema(databaseUrl);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'colonyhub-migrations-'));
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  afterAll(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    await sql.end();
  });

  it('menjalankan berkas berurutan dan panggilan kedua tidak menjalankan apa pun', async () => {
    write('0001_isi.sql', `INSERT INTO urutan (nama) VALUES ('kedua');`);
    write('0000_awal.sql', `CREATE TABLE urutan (nama text); INSERT INTO urutan VALUES ('pertama');`);
    write('catatan.txt', 'bukan migrasi');

    expect(await runMigrations({ databaseUrl, dir })).toEqual({
      applied: ['0000_awal.sql', '0001_isi.sql'],
      skipped: [],
    });
    expect(await runMigrations({ databaseUrl, dir })).toEqual({
      applied: [],
      skipped: ['0000_awal.sql', '0001_isi.sql'],
    });
    expect((await sql`SELECT nama FROM urutan`).map((r) => r.nama)).toEqual(['pertama', 'kedua']);
  });

  it('menolak berkas terpasang yang isinya berubah, sebelum menjalankan berkas baru', async () => {
    write('0000_awal.sql', 'CREATE TABLE awal (id int);');
    await runMigrations({ databaseUrl, dir });
    write('0000_awal.sql', 'CREATE TABLE awal (id bigint);');
    write('0001_baru.sql', 'CREATE TABLE baru (id int);');

    await expect(runMigrations({ databaseUrl, dir })).rejects.toBeInstanceOf(MigrationChecksumError);
    expect(await tableExists('baru')).toBe(false);
  });

  it('SQL gagal membatalkan berkas itu dan menghentikan berkas berikutnya', async () => {
    write('0000_awal.sql', 'CREATE TABLE awal (id int);');
    write('0001_gagal.sql', 'CREATE TABLE setengah (id int); SELECT * FROM tidak_ada;');
    write('0002_akhir.sql', 'CREATE TABLE akhir (id int);');

    await expect(runMigrations({ databaseUrl, dir })).rejects.toThrow(/0001_gagal\.sql/);
    expect(await tableExists('awal')).toBe(true);
    expect(await tableExists('setengah')).toBe(false);
    expect(await tableExists('akhir')).toBe(false);
    expect(await recorded()).toEqual(['0000_awal.sql']);
  });

  it('baseline mencatat 0000 sampai 0004 tanpa menjalankannya, lalu melanjutkan berkas berikutnya', async () => {
    for (let i = 0; i <= 5; i += 1) write(`000${i}_m.sql`, `CREATE TABLE m${i} (id int);`);
    await sql`CREATE TABLE m0 (sudah_ada int)`;
    for (const i of [1, 2, 3, 4]) await sql`CREATE TABLE ${sql(`m${i}`)} (sudah_ada int)`;
    const old = ['0000_m.sql', '0001_m.sql', '0002_m.sql', '0003_m.sql', '0004_m.sql'];

    expect(await runMigrations({ databaseUrl, dir, baseline: '0004' })).toEqual({
      applied: ['0005_m.sql'],
      skipped: old,
    });
    const columns = await sql`
      SELECT DISTINCT column_name FROM information_schema.columns WHERE table_name IN ('m0', 'm4')`;
    expect(columns.map((c) => c.column_name)).toEqual(['sudah_ada']);
    expect(await tableExists('m5')).toBe(true);
    expect(await recorded()).toEqual([...old, '0005_m.sql']);
    expect((await runMigrations({ databaseUrl, dir })).applied).toEqual([]);
  });

  it('menolak baseline bila tabel dari berkas itu belum ada, tanpa meninggalkan catatan', async () => {
    write('0000_awal.sql', '-- CREATE TABLE komentar\nCREATE TABLE IF NOT EXISTS "awal" (id int);');
    write('0001_isi.sql', 'create table public.isi (id int);');
    write('0002_baru.sql', 'CREATE TABLE baru (id int);');

    await expect(runMigrations({ databaseUrl, dir, baseline: '0001' })).rejects.toThrow(/awal, isi/);
    await sql`CREATE TABLE awal (id int)`;
    await expect(runMigrations({ databaseUrl, dir, baseline: '0001' })).rejects.toThrow(/: isi/);
    expect(await tableExists('schema_migrations')).toBe(false);
    expect(await tableExists('baru')).toBe(false);
  });

  it('menolak baseline=0004 dengan migrasi repo di database kosong', () =>
    expect(runMigrations({ databaseUrl, dir: MIGRATIONS_DIR, baseline: '0004' })).rejects.toThrow(/users/));

  it('menolak baseline yang tidak cocok dengan berkas mana pun', async () => {
    write('0000_awal.sql', 'CREATE TABLE awal (id int);');
    await expect(runMigrations({ databaseUrl, dir, baseline: '0009' })).rejects.toThrow(/baseline/);
    expect(await tableExists('awal')).toBe(false);
  });

  it('dua pelaksana bersamaan memasang setiap berkas tepat sekali', async () => {
    write('0000_awal.sql', 'CREATE TABLE awal (id int); SELECT pg_sleep(0.2);');
    write('0001_isi.sql', 'INSERT INTO awal VALUES (1);');
    const results = await Promise.all([
      runMigrations({ databaseUrl, dir }),
      runMigrations({ databaseUrl, dir }),
    ]);
    expect(results.flatMap((r) => r.applied).sort()).toEqual(['0000_awal.sql', '0001_isi.sql']);
    expect(await sql`SELECT id FROM awal`).toHaveLength(1);
  });

  it('reset menghapus isi lama dan memasang semua migrasi repo; catatannya memakai RLS', async () => {
    await sql`CREATE TABLE sisa (id int)`;
    await resetBusinessTestDatabase(databaseUrl);

    expect(await tableExists('sisa')).toBe(false);
    expect(await tableExists('article_snapshots')).toBe(true);
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    expect(await recorded()).toEqual(files);
    const [row] = await sql`SELECT relrowsecurity FROM pg_class WHERE oid = 'public.schema_migrations'::regclass`;
    expect(row!.relrowsecurity).toBe(true);
  });
});
