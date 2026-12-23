import { getTableConfig } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  expenseCategories,
  expenses,
  invoiceLines,
  invoices,
  paymentAllocations,
  payments,
  projectMilestones,
  retainers,
} from '../business/schema';
import { resetBusinessTestDatabase } from '../business/testing';
import { expectAsDescribed } from './as-described';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const TABLES = [invoices, invoiceLines, payments, paymentAllocations, expenseCategories, expenses, retainers];

describe.skipIf(!databaseUrl)('migration 0009', () => {
  let sql: postgres.Sql;
  let userId: string;
  let clientId: string;

  beforeAll(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => {} });
    userId = await insert('users', { email: 'tim@contoh.test', password_hash: 'x', display_name: 'Tim Contoh' });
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
    const [created] = await sql`INSERT INTO ${sql(table)} ${sql(row as Record<string, string>)} RETURNING *`;
    return created!.id;
  }
  const invoice = (extra: Record<string, unknown> = {}) =>
    insert('invoices', { client_id: clientId, locale: 'id', service_total: 100, passthrough_total: 0, total: 100, ...extra });
  const issued = {
    status: 'terbit',
    number: 'INV-2027-0001',
    issued_at: new Date(),
    issue_on: '2027-01-05',
    due_on: '2027-01-19',
    billing_snapshot: '{}',
  };
  const retainer = (extra: Record<string, unknown> = {}) =>
    insert('retainers', { client_id: clientId, name: 'Rawat', lines_json: '[]', issue_day: 5, ...extra });

  it('has the first categories', async () => {
    const rows = await sql`SELECT label FROM expense_categories WHERE active ORDER BY sort`;
    expect(rows.map(({ label }) => label)).toEqual([
      'Freelancer',
      'KOL',
      'Operasional',
      'Tools',
      'Iklan & promosi',
      'Transport',
      'Pajak & administrasi',
      'Pengembalian dana klien',
      'Lainnya',
    ]);
  });

  it('refuses amounts that do not add up, whatever the code does', async () => {
    await expect(invoice({ total: 101 })).rejects.toThrow(/invoices_total_check/);
    const id = await invoice();
    const line = { invoice_id: id, sort: 0, kind: 'jasa', unit: 'creative', description: 'x', quantity: 2, unit_price: 60 };
    await expect(insert('invoice_lines', { ...line, discount: 20, amount: 101 })).rejects.toThrow(/invoice_lines_product_check/);
    await expect(insert('invoice_lines', { ...line, unit: null, amount: 120 })).rejects.toThrow(/invoice_lines_service_unit_check/);
    await insert('invoice_lines', { ...line, discount: 20, amount: 100 });
    const payment = { invoice_id: id, received_on: '2027-01-08', method: 'transfer', created_by: userId };
    await expect(insert('payments', { ...payment, cash_amount: 0 })).rejects.toThrow(/payments_amount_check/);
    await expect(insert('payments', { ...payment, cash_amount: 1, status: 'batal' })).rejects.toThrow(/payments_void_check/);
    await expect(invoice({ written_off_amount: 5 })).rejects.toThrow(/invoices_write_off_check/);
    const expense = { spent_on: '2027-01-08', category_key: 'iklan', description: 'x', amount: 1, created_by: userId };
    await expect(insert('expenses', { ...expense, fund: 'titipan' })).rejects.toThrow(/expenses_fund_client_check/);
    await expect(insert('expenses', { ...expense, fund: 'bisnis', amount: 0 })).rejects.toThrow(/expenses_amount_check/);
  });

  it('gives a number only to what is issued, and bills a month or a milestone once', async () => {
    await expect(invoice({ status: 'terbit' })).rejects.toThrow(/invoices_issued_check/);
    await expect(invoice({ ...issued, status: 'draft' })).rejects.toThrow(/invoices_draft_check/);
    await expect(invoice({ ...issued, due_on: '2027-01-04' })).rejects.toThrow(/invoices_due_check/);
    await expect(invoice({ status: 'batal' })).rejects.toThrow(/invoices_void_check/);
    await invoice(issued);
    await expect(invoice(issued)).rejects.toThrow(/invoices_number_uidx/);
    const month = { retainer_id: await retainer(), retainer_period: '2027-01' };
    const step = { source_milestone_id: userId };
    for (const source of [month, step]) {
      await invoice({ ...source, status: 'batal', void_reason: 'x' });
      await invoice(source);
      await expect(invoice(source)).rejects.toThrow(/_uidx/);
    }
    await expect(retainer({ status: 'aktif' })).rejects.toThrow(/retainers_active_check/);
  });

  it('turns on row level security and matches schema.ts', async () => {
    const names = TABLES.map((table) => getTableConfig(table).name);
    const rows = await sql`
      SELECT relname FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relrowsecurity AND relname IN ${sql(names)}`;
    expect(rows).toHaveLength(TABLES.length);
    for (const table of [...TABLES, projectMilestones]) await expectAsDescribed(sql, table);
  });
});
