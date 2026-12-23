import { getTableConfig } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { contentItems, kolCampaigns, kolPlacements, kols } from '../business/schema';
import { assertDisposableDatabase, resetBusinessTestDatabase } from '../business/testing';
import { expectAsDescribed } from './as-described';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const TABLES = [contentItems, kols, kolCampaigns, kolPlacements];

describe.skipIf(!databaseUrl)('migration 0010', () => {
  let sql: postgres.Sql;
  let clientId: string;

  beforeAll(async () => {
    assertDisposableDatabase(databaseUrl);
    await resetBusinessTestDatabase(databaseUrl);
    sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => {} });
  });
  beforeEach(async () => {
    await sql`TRUNCATE clients, kols CASCADE`;
    clientId = await insert('clients', { name: 'PT Contoh Satu', kind: 'perusahaan', first_source: 'instagram', last_activity_on: '2027-01-08' });
  });
  afterAll(async () => {
    await sql.end();
    await resetBusinessTestDatabase(databaseUrl);
  });

  async function insert(table: string, row: Record<string, unknown>): Promise<string> {
    const [created] = await sql`INSERT INTO ${sql(table)} ${sql(row as Record<string, string>)} RETURNING *`;
    return created!.id;
  }
  const content = (extra: object = {}) =>
    insert('content_items', { client_id: clientId, channel: 'instagram', format: 'feed', title: 'Promo', ...extra });
  const campaign = (extra: object = {}) => insert('kol_campaigns', { client_id: clientId, name: 'Peluncuran', fund: 'bisnis', ...extra });

  it('refuses content that is scheduled without a date, live without a link, or waiting without one', async () => {
    await expect(content({ status: 'dijadwalkan' })).rejects.toThrow(/content_items_planned_check/);
    await expect(content({ status: 'tayang' })).rejects.toThrow(/content_items_published_check/);
    await expect(content({ status: 'menunggu_klien' })).rejects.toThrow(/content_items_waiting_check/);
    await expect(content({ status: 'arsip' })).rejects.toThrow(/content_items_status_check/);
    await expect(content({ channel: 'koran' })).rejects.toThrow(/content_items_channel_check/);
    await expect(content({ planned_time: '24:00' })).rejects.toThrow(/content_items_planned_time_check/);
  });

  it('knows a fee once it is agreed, and one expense for one paid fee', async () => {
    const row = { campaign_id: await campaign(), kol_id: await insert('kols', { name: 'Kreator Contoh' }), deliverable: '1 Reels' };
    const placement = (extra: object) => insert('kol_placements', { ...row, ...extra });
    const created_by = await insert('users', { email: 'tim@contoh.test', password_hash: 'x', display_name: 'Tim Contoh' });
    const expense_id = await insert('expenses', { spent_on: '2027-01-08', category_key: 'kol', description: 'Honor KOL', amount: 1, fund: 'bisnis', created_by });
    for (const status of ['ditawarkan', 'batal']) await placement({ status });
    for (const status of ['disepakati', 'tayang']) await expect(placement({ status })).rejects.toThrow(/kol_placements_fee_check/);
    await expect(placement({ agreed_fee: -1 })).rejects.toThrow(/kol_placements_agreed_fee_check/);
    await expect(placement({ status: 'dibayar', agreed_fee: 1 })).rejects.toThrow(/kol_placements_paid_check/);
    await expect(placement({ status: 'tayang', agreed_fee: 1, expense_id })).rejects.toThrow(/kol_placements_paid_check/);
    await placement({ status: 'dibayar', agreed_fee: 1, expense_id });
    await expect(placement({ status: 'dibayar', agreed_fee: 1, expense_id })).rejects.toThrow(/kol_placements_expense_uidx/);
    await expect(campaign({ starts_on: '2027-02-01', ends_on: '2027-01-01' })).rejects.toThrow(/kol_campaigns_ends_check/);
    await expect(placement({ status: 'dibayar', agreed_fee: 1, expense_id: row.kol_id })).rejects.toThrow(/kol_placements_expense_id_fkey/);
    await expect(sql`DELETE FROM expenses`).rejects.toThrow(/kol_placements/);
    await expect(sql`DELETE FROM kols`).rejects.toThrow(/kol_placements/);
  });

  it('is what schema.ts describes, closed to every other role', async () => {
    for (const table of TABLES) await expectAsDescribed(sql, table);
    const names = TABLES.map((table) => getTableConfig(table).name);
    const rows = await sql`SELECT relname FROM pg_class WHERE relrowsecurity AND relname IN ${sql(names)}`;
    expect(rows).toHaveLength(TABLES.length);
  });
});
