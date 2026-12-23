import { getTableConfig } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  clientProjects,
  projectCycles,
  projectDeliverables,
  projectLinks,
  projectMilestones,
  projectReviewPoints,
  teamMembers,
} from '../business/schema';
import { assertDisposableDatabase, dropBusinessTestSchema, resetBusinessTestDatabase } from '../business/testing';
import { MIGRATIONS_DIR, runMigrations } from '../migrate';
import { expectAsDescribed } from './as-described';
import { migrateThrough } from './migrate-through';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const TABLES = [
  teamMembers,
  clientProjects,
  projectDeliverables,
  projectMilestones,
  projectReviewPoints,
  projectLinks,
  projectCycles,
];

describe.skipIf(!databaseUrl)('migration 0008', () => {
  let sql: postgres.Sql;
  let userId: string;
  let clientId: string;

  beforeAll(async () => {
    assertDisposableDatabase(databaseUrl);
    await resetBusinessTestDatabase(databaseUrl);
    sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => {} });
    userId = await insert('users', { email: 'tim@contoh.test', password_hash: 'scrypt:a:b', display_name: 'Tim Contoh' });
  });
  beforeEach(async () => {
    await sql`TRUNCATE clients, team_members CASCADE`;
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
  const member = (extra: Record<string, unknown> = {}) => insert('team_members', { name: 'Rina Contoh', kind: 'tim', ...extra });
  const project = (extra: Record<string, unknown> = {}) =>
    insert('client_projects', {
      client_id: clientId,
      name: 'Website baru',
      model: 'seed',
      units: ['creative'],
      stage: 'discover',
      start_on: '2027-01-08',
      ...extra,
    });

  it('fills in the defaults of the data contract', async () => {
    await member();
    const id = await project();
    await insert('project_deliverables', { project_id: id, unit: 'creative', title: 'Logo', sort: 0 });
    await insert('project_milestones', { project_id: id, title: 'Tayang', sort: 0 });
    await insert('project_cycles', { project_id: id, period: '2027-01', focus: 'Iklan' });
    await insert('project_review_points', { project_id: id, title: 'Tinjau', planned_on: '2027-01-08' });
    await insert('project_links', { project_id: id, label: 'Figma', url: 'https://contoh.test' });
    expect([...(await sql`SELECT units, max_active, default_rate, rate_unit, status, revision FROM team_members`)]).toEqual([
      { units: [], max_active: 5, default_rate: null, rate_unit: null, status: 'aktif', revision: 1 },
    ]);
    expect([...(await sql`SELECT status, closed_on, revision FROM client_projects`)]).toEqual([
      { status: 'berjalan', closed_on: null, revision: 1 },
    ]);
    expect([...(await sql`SELECT status, revision FROM project_deliverables`)]).toEqual([{ status: 'belum', revision: 1 }]);
    expect([
      ...(await sql`
        SELECT status, bill_when, amount, source_milestone_id, source_installment_id, revision FROM project_milestones`),
    ]).toEqual([
      { status: 'belum', bill_when: 'selesai', amount: null, source_milestone_id: null, source_installment_id: null, revision: 1 },
    ]);
    expect([...(await sql`SELECT revision FROM project_review_points UNION ALL SELECT revision FROM project_links`)]).toEqual([
      { revision: 1 },
      { revision: 1 },
    ]);
    expect([...(await sql`SELECT status, summary FROM project_cycles`)]).toEqual([{ status: 'berjalan', summary: null }]);
  });

  it('refuses values outside each list', async () => {
    await expect(member({ kind: 'magang' })).rejects.toThrow(/team_members_kind_check/);
    await expect(member({ units: ['desain'] })).rejects.toThrow(/team_members_units_check/);
    await expect(member({ status: 'cuti' })).rejects.toThrow(/team_members_status_check/);
    await expect(member({ rate_unit: 'hari' })).rejects.toThrow(/team_members_rate_unit_check/);
    await expect(member({ whatsapp_digits: '0812' })).rejects.toThrow(/team_members_whatsapp_digits_check/);
    for (const max_active of [0, 51]) await expect(member({ max_active })).rejects.toThrow(/team_members_max_active_check/);
    await expect(project({ model: 'besar' })).rejects.toThrow(/client_projects_model_check/);
    await expect(project({ units: ['desain'] })).rejects.toThrow(/client_projects_units_check/);
    await expect(project({ stage: 'selesai' })).rejects.toThrow(/client_projects_stage_check/);
    await expect(project({ status: 'arsip' })).rejects.toThrow(/client_projects_status_check/);
    const id = await project();
    const row = { project_id: id, unit: 'creative', title: 'Logo', sort: 0 };
    await expect(insert('project_deliverables', { ...row, unit: 'desain' })).rejects.toThrow(/project_deliverables_unit_check/);
    await expect(insert('project_deliverables', { ...row, status: 'batal' })).rejects.toThrow(/project_deliverables_status_check/);
    const milestone = { project_id: id, title: 'Tayang', sort: 0 };
    await expect(insert('project_milestones', { ...milestone, status: 'batal' })).rejects.toThrow(/project_milestones_status_check/);
    await expect(insert('project_milestones', { ...milestone, bill_when: 'nanti' })).rejects.toThrow(/project_milestones_bill_when_check/);
    const cycle = { project_id: id, period: '2027-01', focus: '' };
    await expect(insert('project_cycles', { ...cycle, period: '2027-13' })).rejects.toThrow(/project_cycles_period_check/);
    await expect(insert('project_cycles', { ...cycle, status: 'jeda' })).rejects.toThrow(/project_cycles_status_check/);
  });

  it('keeps amounts whole Rupiah that can be billed', async () => {
    const id = await project();
    const milestone = { project_id: id, title: 'Tayang', sort: 0 };
    await expect(insert('project_milestones', { ...milestone, amount: -1 })).rejects.toThrow(/project_milestones_amount_check/);
    await expect(member({ default_rate: -1, rate_unit: 'jam' })).rejects.toThrow(/team_members_default_rate_check/);
    await expect(member({ default_rate: 100_000 })).rejects.toThrow(/team_members_rate_check/);
    await insert('project_milestones', { ...milestone, amount: 1_000_000_000_000 });
    // Without its date it could never be billed.
    await expect(insert('project_milestones', { ...milestone, bill_when: 'tanggal' })).rejects.toThrow(/project_milestones_bill_date_check/);
    await insert('project_milestones', { ...milestone, bill_when: 'tanggal', due_on: '2027-01-08' });
  });

  it('knows when a project was closed, a milestone finished, and why a project was cancelled', async () => {
    const closed_on = '2027-02-01';
    for (const status of ['selesai', 'batal']) {
      await expect(project({ status, cancel_reason: status === 'batal' ? 'x' : null })).rejects.toThrow(/client_projects_closed_check/);
    }
    for (const status of ['berjalan', 'jeda']) {
      await expect(project({ status, closed_on })).rejects.toThrow(/client_projects_closed_check/);
    }
    await expect(project({ status: 'batal', closed_on })).rejects.toThrow(/client_projects_cancel_reason_check/);
    await expect(project({ status: 'selesai', closed_on, cancel_reason: 'x' })).rejects.toThrow(/client_projects_cancel_reason_check/);
    await project({ status: 'batal', closed_on, cancel_reason: 'Klien berhenti' });
    const id = await project({ status: 'selesai', closed_on });
    await expect(project({ due_on: '2027-01-07' })).rejects.toThrow(/client_projects_due_check/);
    const milestone = { project_id: id, title: 'Tayang', sort: 0 };
    await expect(insert('project_milestones', { ...milestone, status: 'selesai' })).rejects.toThrow(/project_milestones_completed_check/);
    await expect(insert('project_milestones', { ...milestone, completed_on: closed_on })).rejects.toThrow(/project_milestones_completed_check/);
    await insert('project_milestones', { ...milestone, status: 'selesai', completed_on: closed_on });
  });

  it('has one project per proposal version, one cycle per month and one member per account', async () => {
    const proposalId = await insert('proposals', { client_id: clientId, title: 'x', model: 'seed', locale: 'id', draft_json: sql.json({}) });
    const versionId = await insert('proposal_versions', {
      proposal_id: proposalId,
      version_no: 1,
      content_json: sql.json({}),
      content_hash: 'x',
      once_total: 0,
      monthly_total: 0,
      sent_at: new Date(),
      sent_by: userId,
    });
    const id = await project({ proposal_version_id: versionId });
    await expect(project({ proposal_version_id: versionId })).rejects.toThrow(/client_projects_proposal_version_uidx/);
    // Any number of projects without a proposal.
    await project();
    await project();
    await insert('project_cycles', { project_id: id, period: '2027-01', focus: '' });
    await expect(insert('project_cycles', { project_id: id, period: '2027-01', focus: '' })).rejects.toThrow(/project_cycles_period_uidx/);
    await member({ user_id: userId });
    await expect(member({ user_id: userId })).rejects.toThrow(/team_members_user_uidx/);
    await member();
    await member();
  });

  it('never deletes projects along with something else', async () => {
    const memberId = await member({ user_id: userId });
    const id = await project({ lead_member_id: memberId });
    await insert('project_deliverables', { project_id: id, unit: 'creative', title: 'Logo', sort: 0 });
    await expect(sql`DELETE FROM clients WHERE id = ${clientId}`).rejects.toThrow(/client_projects/);
    await expect(sql`DELETE FROM client_projects WHERE id = ${id}`).rejects.toThrow(/project_deliverables/);
    await expect(sql`DELETE FROM team_members WHERE id = ${memberId}`).rejects.toThrow(/client_projects/);
    await expect(sql`DELETE FROM users WHERE id = ${userId}`).rejects.toThrow(/team_members/);
  });

  it('turns on row level security without any policy', async () => {
    const names = TABLES.map((table) => getTableConfig(table).name);
    const rows = await sql`
      SELECT relname FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relrowsecurity AND relname IN ${sql(names)}`;
    expect(rows.map((row) => row.relname).sort()).toEqual([...names].sort());
    expect(await sql`SELECT policyname FROM pg_policies WHERE schemaname = 'public'`).toHaveLength(0);
  });

  it('has the columns, types, defaults, keys and indexes that schema.ts describes', async () => {
    for (const table of TABLES) await expectAsDescribed(sql, table);
  });
});

describe.skipIf(!databaseUrl)('applying migration 0008', () => {
  afterAll(() => resetBusinessTestDatabase(databaseUrl));

  it('gives up quickly while someone writes to clients, and can be run again', async () => {
    await dropBusinessTestSchema(databaseUrl);
    await migrateThrough(databaseUrl, '0007');
    const sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => {} });
    try {
      await sql.begin(async (tx) => {
        await tx`
          INSERT INTO clients (name, kind, first_source, last_activity_on)
          VALUES ('PT Contoh Satu', 'perusahaan', 'iklan', '2027-01-08')`;
        const started = Date.now();
        await expect(runMigrations({ databaseUrl, dir: MIGRATIONS_DIR })).rejects.toThrow(/lock timeout/);
        expect(Date.now() - started).toBeLessThan(5000);
      });
    } finally {
      await sql.end();
    }
    const { applied } = await runMigrations({ databaseUrl, dir: MIGRATIONS_DIR });
    expect(applied[0]).toBe('0008_projects_team.sql');
  }, 15_000);
});
