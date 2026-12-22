import { is, SQL } from 'drizzle-orm';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  businessOperations,
  clientAccessRecords,
  clientContacts,
  clients,
  leadActivities,
  leads,
  renewals,
} from '../business/schema';
import {
  assertDisposableDatabase,
  dropBusinessTestSchema,
  resetBusinessTestDatabase,
} from '../business/testing';
import { MIGRATIONS_DIR, runMigrations } from '../migrate';
import { migrateThrough } from './migrate-through';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const TABLES = [clients, clientContacts, leads, leadActivities, clientAccessRecords, renewals];
/** Also a table of 0005 that 0006 adds an index to. */
const DESCRIBED = [...TABLES, businessOperations];

describe.skipIf(!databaseUrl)('migration 0006', () => {
  let sql: postgres.Sql;
  let userId: string;
  let clientId: string;

  beforeAll(async () => {
    assertDisposableDatabase(databaseUrl);
    await resetBusinessTestDatabase(databaseUrl);
    sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => {} });
    const [user] = await sql`
      INSERT INTO users (email, password_hash, display_name)
      VALUES ('tim@contoh.test', 'scrypt:a:b', 'Tim Contoh') RETURNING id`;
    userId = user!.id;
  });
  beforeEach(async () => {
    await sql`TRUNCATE clients CASCADE`;
    clientId = await insert('clients', {
      name: 'PT Contoh Satu',
      kind: 'perusahaan',
      first_source: 'instagram',
      last_activity_on: '2027-01-08',
    });
  });
  afterAll(async () => {
    await sql.end();
    await resetBusinessTestDatabase(databaseUrl);
  });

  async function insert(table: string, row: Record<string, unknown>): Promise<string> {
    const [created] = await sql`INSERT INTO ${sql(table)} ${sql(row as Record<string, string>)} RETURNING id`;
    return created!.id;
  }

  const lead = (extra: Record<string, unknown> = {}) =>
    insert('leads', {
      client_id: clientId,
      title: 'Website perusahaan',
      source: 'instagram',
      received_on: '2027-01-08',
      ...extra,
    });
  const contact = (extra: Record<string, unknown> = {}) =>
    insert('client_contacts', { client_id: clientId, name: 'Budi Contoh', ...extra });
  const renewal = (extra: Record<string, unknown> = {}) =>
    insert('renewals', { kind: 'domain', name: 'contoh.test', expires_on: '2027-06-01', payer: 'klien', ...extra });

  it('fills in the defaults of the data contract', async () => {
    await lead();
    await contact();
    await renewal();
    expect([...(await sql`SELECT stage, locale, revision, anonymized_at, entered_as_client FROM clients`)]).toEqual([
      { stage: 'prospek', locale: 'id', revision: 1, anonymized_at: null, entered_as_client: false },
    ]);
    expect([...(await sql`SELECT stage, reached_stage, units, revision, closed_at FROM leads`)]).toEqual([
      { stage: 'baru', reached_stage: 'baru', units: [], revision: 1, closed_at: null },
    ]);
    expect([...(await sql`SELECT is_primary, is_billing FROM client_contacts`)]).toEqual([
      { is_primary: false, is_billing: false },
    ]);
    expect([...(await sql`SELECT client_id, remind_days, status, auto_renew FROM renewals`)]).toEqual([
      { client_id: null, remind_days: [30, 14, 7], status: 'aktif', auto_renew: false },
    ]);
  });

  it('refuses a lost lead without a reason', async () => {
    await expect(lead({ stage: 'kalah' })).rejects.toThrow(/leads_lost_reason_check/);
    const id = await lead();
    await expect(sql`UPDATE leads SET stage = 'kalah' WHERE id = ${id}`).rejects.toThrow(/leads_lost_reason_check/);
    await lead({ stage: 'kalah', lost_reason: 'Anggaran ditunda' });
  });

  it('allows one primary contact per client', async () => {
    await contact({ is_primary: true });
    await expect(contact({ is_primary: true })).rejects.toThrow(/client_contacts_primary_uidx/);
    await contact();
    await contact();
    const other = await insert('clients', {
      name: 'Toko Contoh',
      kind: 'perorangan',
      first_source: 'artikel',
      last_activity_on: '2027-01-08',
    });
    await contact({ client_id: other, is_primary: true });
  });

  it('refuses values outside each list', async () => {
    await expect(lead({ stage: 'selesai' })).rejects.toThrow(/leads_stage_check/);
    for (const closed of ['menang', 'kalah']) {
      await expect(lead({ reached_stage: closed })).rejects.toThrow(/leads_reached_stage_check/);
    }
    await lead({ reached_stage: 'proposal' });
    await expect(lead({ source: 'whatsapp' })).rejects.toThrow(/leads_source_check/);
    await expect(lead({ units: ['social', 'seo'] })).rejects.toThrow(/leads_units_check/);
    await lead({ units: ['strategy', 'creative', 'web-development', 'growth', 'social', 'data-analytics'] });

    const client = { name: 'A', kind: 'perusahaan', first_source: 'iklan', last_activity_on: '2027-01-08' };
    await expect(insert('clients', { ...client, kind: 'yayasan' })).rejects.toThrow(/clients_kind_check/);
    await expect(insert('clients', { ...client, stage: 'baru' })).rejects.toThrow(/clients_stage_check/);
    await expect(insert('clients', { ...client, locale: 'fr' })).rejects.toThrow(/clients_locale_check/);
    await expect(insert('clients', { ...client, first_source: 'email' })).rejects.toThrow(
      /clients_first_source_check/,
    );

    const activity = { lead_id: await lead(), happened_on: '2027-01-08', summary: 'Isi', created_by: userId };
    await insert('lead_activities', { ...activity, channel: 'whatsapp' });
    await expect(insert('lead_activities', { ...activity, channel: 'instagram' })).rejects.toThrow(
      /lead_activities_channel_check/,
    );

    await expect(renewal({ kind: 'ssl' })).rejects.toThrow(/renewals_kind_check/);
    await expect(renewal({ payer: 'vendor' })).rejects.toThrow(/renewals_payer_check/);
    await expect(renewal({ status: 'jeda' })).rejects.toThrow(/renewals_status_check/);
    await expect(renewal({ cost: -1 })).rejects.toThrow(/renewals_cost_check/);
    for (const days of [[7, 0], [-1], [366], [7, null], [null]]) {
      await expect(renewal({ remind_days: days }), String(days)).rejects.toThrow(/renewals_remind_days_check/);
    }
    await renewal({ remind_days: [365, 1] });
  });

  it('stores WhatsApp numbers as international digits only', async () => {
    await contact({ whatsapp_digits: '6281234567890' });
    for (const bad of ['0812-3456-7890', '+6281234567890', '081234567890', '1234567', '1234567890123456']) {
      await expect(contact({ whatsapp_digits: bad }), bad).rejects.toThrow(/client_contacts_whatsapp_digits_check/);
    }
  });

  it('never deletes business records along with a client, a lead or a user', async () => {
    const removeClient = () => sql`DELETE FROM clients WHERE id = ${clientId}`;
    const access = await insert('client_access_records', {
      client_id: clientId,
      service_name: 'Google Analytics',
      holder_name: 'Budi Contoh',
      granted_on: '2027-01-08',
    });
    await expect(removeClient()).rejects.toThrow(/client_access_records/);
    await sql`DELETE FROM client_access_records WHERE id = ${access}`;

    const domain = await renewal({ client_id: clientId });
    await expect(removeClient()).rejects.toThrow(/renewals/);
    await sql`DELETE FROM renewals WHERE id = ${domain}`;

    const leadId = await lead({ owner_id: userId });
    await insert('lead_activities', {
      lead_id: leadId,
      happened_on: '2027-01-08',
      channel: 'telepon',
      summary: 'Isi',
      created_by: userId,
    });
    await expect(removeClient()).rejects.toThrow(/leads/);
    await expect(sql`DELETE FROM leads WHERE id = ${leadId}`).rejects.toThrow(/lead_activities/);
    await expect(sql`DELETE FROM users WHERE id = ${userId}`).rejects.toThrow(/violates foreign key/);
  });

  it('turns on row level security without any policy', async () => {
    const names = TABLES.map((table) => getTableConfig(table).name);
    const rows = await sql`
      SELECT relname FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relrowsecurity AND relname IN ${sql(names)}`;
    expect(rows.map((row) => row.relname).sort()).toEqual([...names].sort());
    expect(await sql`SELECT policyname FROM pg_policies WHERE schemaname = 'public'`).toHaveLength(0);
  });

  it('has the columns, types, defaults, foreign keys and indexes that schema.ts describes', async () => {
    const dialect = new PgDialect();
    // Postgres leaves out the table name and the quotes.
    const textOf = (expression: SQL) =>
      dialect.sqlToQuery(expression).sql.replace(/"\w+"\."(\w+)"/g, '$1');
    for (const table of DESCRIBED) {
      const config = getTableConfig(table);
      const columns = await sql`
        SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS required,
          pg_get_expr(d.adbin, d.adrelid) AS default
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE a.attrelid = ${config.name}::regclass AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY a.attname`;
      for (const column of columns) {
        const described = config.columns.find((candidate) => candidate.name === column.name)?.default;
        if (column.default === null || is(described, SQL)) continue;
        // A constant: compare its value, not how Postgres writes it.
        const [row] = await sql.unsafe(`SELECT ${column.default} AS value`);
        column.default = row!.value;
      }
      expect([...columns], config.name).toEqual(
        config.columns
          .map((column) => ({
            name: column.name,
            type: column.getSQLType(),
            required: column.notNull,
            default: is(column.default, SQL) ? textOf(column.default) : (column.default ?? null),
          }))
          .sort((a, b) => (a.name < b.name ? -1 : 1)),
      );

      const foreignKeys = await sql`
        SELECT a.attname AS column, c.confrelid::regclass::text AS target,
          CASE c.confdeltype WHEN 'r' THEN 'restrict' WHEN 'c' THEN 'cascade' ELSE 'other' END AS "onDelete"
        FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.conrelid = ${config.name}::regclass AND c.contype = 'f'
        ORDER BY a.attname`;
      expect([...foreignKeys], config.name).toEqual(
        config.foreignKeys
          .map((key) => ({
            column: key.reference().columns[0]!.name,
            target: getTableConfig(key.reference().foreignTable).name,
            onDelete: key.onDelete,
          }))
          .sort((a, b) => (a.column < b.column ? -1 : 1)),
      );

      const indexes = await sql`
        SELECT c.relname AS name, i.indisunique AS unique, pg_get_expr(i.indpred, i.indrelid) AS predicate,
          ARRAY(
            SELECT pg_get_indexdef(i.indexrelid, n, true) || CASE i.indoption[n - 1] & 1 WHEN 1 THEN ' desc' ELSE '' END
            FROM generate_series(1, i.indnkeyatts) n
          ) AS columns
        FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
        WHERE i.indrelid = ${config.name}::regclass AND NOT i.indisprimary
        ORDER BY c.relname`;
      expect([...indexes], config.name).toEqual(
        config.indexes
          .map(({ config: index }) => ({
            name: index.name,
            unique: index.unique,
            predicate: index.where ? textOf(index.where) : null,
            columns: index.columns.map((column) => {
              if (is(column, SQL)) return textOf(column);
              const { name, indexConfig } = column as { name: string; indexConfig: { order?: string } };
              return indexConfig.order === 'desc' ? `${name} desc` : name;
            }),
          }))
          .sort((a, b) => (a.name! < b.name! ? -1 : 1)),
      );
    }
  });
});

describe.skipIf(!databaseUrl)('applying migration 0006', () => {
  afterAll(() => resetBusinessTestDatabase(databaseUrl));

  it('gives up quickly while someone writes to users, and can be run again', async () => {
    await dropBusinessTestSchema(databaseUrl);
    await migrateThrough(databaseUrl, '0005');
    const sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => {} });
    try {
      await sql.begin(async (tx) => {
        await tx`
          INSERT INTO users (email, password_hash, display_name) VALUES ('tim@contoh.test', 'scrypt:a:b', 'Tim Contoh')`;
        const started = Date.now();
        await expect(runMigrations({ databaseUrl, dir: MIGRATIONS_DIR })).rejects.toThrow(/lock timeout/);
        expect(Date.now() - started).toBeLessThan(5000);
      });
    } finally {
      await sql.end();
    }
    const { applied } = await runMigrations({ databaseUrl, dir: MIGRATIONS_DIR });
    expect(applied[0]).toBe('0006_clients_leads.sql');
  }, 15_000);
});
