import { getTableConfig } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  businessProfile,
  documentCounters,
  proposals,
  proposalVersions,
  reviewDecisions,
  reviewLinks,
} from '../business/schema';
import {
  assertDisposableDatabase,
  dropBusinessTestSchema,
  resetBusinessTestDatabase,
} from '../business/testing';
import { MIGRATIONS_DIR, runMigrations } from '../migrate';
import { expectAsDescribed } from './as-described';
import { migrateThrough } from './migrate-through';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const TABLES = [businessProfile, documentCounters, proposals, proposalVersions, reviewLinks, reviewDecisions];
const HASH = 'a'.repeat(64);

describe.skipIf(!databaseUrl)('migration 0007', () => {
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
    await sql`TRUNCATE clients, business_profile, document_counters CASCADE`;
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
  const proposal = (extra: Record<string, unknown> = {}) =>
    insert('proposals', {
      client_id: clientId,
      title: 'Website perusahaan',
      model: 'seed',
      locale: 'id',
      draft_json: sql.json({}),
      ...extra,
    });
  const version = (proposalId: string, extra: Record<string, unknown> = {}) =>
    insert('proposal_versions', {
      proposal_id: proposalId,
      version_no: 1,
      content_json: sql.json({ title: 'Website perusahaan' }),
      content_hash: HASH,
      once_total: 10_000_000,
      monthly_total: 0,
      sent_at: new Date(),
      sent_by: userId,
      ...extra,
    });
  const link = (extra: Record<string, unknown> = {}) =>
    insert('review_links', {
      kind: 'proposal',
      target_id: clientId,
      client_id: clientId,
      locale: 'id',
      token_hash: HASH,
      snapshot_json: sql.json({}),
      snapshot_hash: HASH,
      expires_at: new Date(),
      created_by: userId,
      ...extra,
    });
  const decision = (linkId: string, extra: Record<string, unknown> = {}) =>
    insert('review_decisions', {
      link_id: linkId,
      decision: 'setuju',
      decided_by_name: 'Budi Contoh',
      decided_at: new Date(),
      ...extra,
    });

  it('fills in the defaults of the data contract', async () => {
    await proposal();
    await decision(await link());
    expect([...(await sql`SELECT number, status, current_version, valid_until, revision FROM proposals`)]).toEqual([
      { number: null, status: 'draft', current_version: 0, valid_until: null, revision: 1 },
    ]);
    expect([...(await sql`SELECT item_ref, note, payload_json FROM review_decisions`)]).toEqual([
      { item_ref: 'utama', note: null, payload_json: null },
    ]);
  });

  it('has one business profile and keeps lists and footers in their form', async () => {
    const profile = {
      legal_name: 'PT Contoh Satu',
      address: 'Jalan Contoh 1',
      email: 'tagihan@contoh.test',
      phone: '021 555 0100',
      document_footer: sql.json({ id: '', en: '' }),
    };
    await expect(insert('business_profile', { ...profile, id: 2 })).rejects.toThrow(/business_profile_id_check/);
    await expect(insert('business_profile', { ...profile, bank_accounts: sql.json({}) })).rejects.toThrow(
      /business_profile_bank_accounts_check/,
    );
    await expect(insert('business_profile', { ...profile, document_footer: sql.json([]) })).rejects.toThrow(
      /business_profile_document_footer_check/,
    );
    await insert('business_profile', profile);
    await expect(insert('business_profile', profile)).rejects.toThrow(/business_profile_pkey/);
  });

  it('counts numbers per kind and year', async () => {
    await insert('document_counters', { kind: 'PRO', year: 2027, last_no: 1 });
    await insert('document_counters', { kind: 'INV', year: 2027, last_no: 1 });
    await insert('document_counters', { kind: 'PRO', year: 2028, last_no: 1 });
    const counter = { kind: 'PRO', year: 2027, last_no: 2 };
    await expect(insert('document_counters', counter)).rejects.toThrow(/document_counters_pkey/);
    await expect(insert('document_counters', { ...counter, kind: 'KWT' })).rejects.toThrow(/kind_check/);
    await expect(insert('document_counters', { ...counter, year: 27 })).rejects.toThrow(/year_check/);
    await expect(insert('document_counters', { ...counter, year: 2029, last_no: -1 })).rejects.toThrow(/last_no_check/);
  });

  it('refuses values outside each list', async () => {
    await expect(proposal({ model: 'besar' })).rejects.toThrow(/proposals_model_check/);
    await expect(proposal({ locale: 'fr' })).rejects.toThrow(/proposals_locale_check/);
    await expect(proposal({ status: 'menang', number: 'PRO-2027-0009', current_version: 1 })).rejects.toThrow(/proposals_status_check/);
    await expect(link({ kind: 'invoice' })).rejects.toThrow(/review_links_kind_check/);
    await expect(link({ locale: 'fr' })).rejects.toThrow(/review_links_locale_check/);
    const kinds = ['proposal', 'deliverable', 'content', 'report', 'portfolio', 'testimonial'];
    for (const [index, kind] of kinds.entries()) await link({ kind, token_hash: `${index}`.repeat(64) });
    const linkId = await link({ token_hash: 'b'.repeat(64) });
    await expect(decision(linkId, { decision: 'mungkin' })).rejects.toThrow(/review_decisions_decision_check/);
  });

  it('gives every proposal that was sent a number and a version', async () => {
    for (const status of ['terkirim', 'disetujui', 'ditolak', 'revisi', 'kedaluwarsa']) {
      await expect(proposal({ status, decided_at: new Date() }), status).rejects.toThrow(/proposals_sent_check/);
      const number = `PRO-2027-${status}`;
      await expect(proposal({ status, number, decided_at: new Date() }), status).rejects.toThrow(/proposals_number_check/);
      await proposal({ status, number, current_version: 1, decided_at: new Date() });
    }
    // Editing one that was sent makes it a draft again, with the number it has.
    for (const status of ['draft', 'dibatalkan']) {
      await expect(proposal({ status, current_version: 1 })).rejects.toThrow(/proposals_number_check/);
      await expect(proposal({ status, number: 'PRO-2027-0002' })).rejects.toThrow(/proposals_number_check/);
    }
    await proposal({ status: 'dibatalkan' });
    await proposal({ number: 'PRO-2027-0001', current_version: 1 });
    await expect(proposal({ number: 'PRO-2027-0001', current_version: 1 })).rejects.toThrow(/proposals_number_uidx/);
  });

  it('knows when an approved proposal was approved', async () => {
    const approved = { status: 'disetujui', number: 'PRO-2027-0001', current_version: 1 };
    await expect(proposal(approved)).rejects.toThrow(/proposals_approved_check/);
    await proposal({ ...approved, decided_at: new Date() });
  });

  it('never changes or deletes a version that was sent', async () => {
    const id = await proposal();
    const sent = await version(id);
    await expect(version(id)).rejects.toThrow(/proposal_versions_number_uidx/);
    await version(id, { version_no: 2 });
    await expect(sql`UPDATE proposal_versions SET once_total = 1 WHERE id = ${sent}`).rejects.toThrow(/never change/);
    await expect(sql`UPDATE proposal_versions SET content_json = '{}'`).rejects.toThrow(/never change/);
    await expect(sql`DELETE FROM proposal_versions WHERE id = ${sent}`).rejects.toThrow(/never change/);
    await expect(sql`DELETE FROM proposals WHERE id = ${id}`).rejects.toThrow(/violates foreign key/);
    const [stored] = await sql`SELECT once_total, content_json FROM proposal_versions WHERE id = ${sent}`;
    expect(stored).toEqual({ once_total: '10000000', content_json: { title: 'Website perusahaan' } });
    await expect(version(id, { version_no: 0 })).rejects.toThrow(/version_no_check/);
    await expect(version(id, { version_no: 3, monthly_total: -1 })).rejects.toThrow(/monthly_total_check/);
    await expect(version(id, { version_no: 3, once_total: -1 })).rejects.toThrow(/once_total_check/);
  });

  it('stores the hash of a token, never the token, and once only', async () => {
    await expect(link({ token_hash: 'q3Jx-token_asli' })).rejects.toThrow(/review_links_token_hash_check/);
    await link();
    await expect(link()).rejects.toThrow(/review_links_token_hash_uidx/);
  });

  it('revokes a link with its reason or not at all', async () => {
    const id = await link();
    const set = (change: Record<string, unknown>) =>
      sql`UPDATE review_links SET ${sql(change as Record<string, string>)} WHERE id = ${id}`;
    await expect(set({ revoked_at: new Date() })).rejects.toThrow(/review_links_revoked_check/);
    await expect(set({ revoke_reason: 'manual' })).rejects.toThrow(/review_links_revoked_check/);
    await expect(set({ revoked_at: new Date(), revoke_reason: 'bosan' })).rejects.toThrow(/revoke_reason_check/);
    await set({ revoked_at: new Date(), revoke_reason: 'diganti' });
    await set({ revoked_at: null, revoke_reason: null });
  });

  it('takes one decision per item of a link', async () => {
    const id = await link();
    await decision(id);
    await expect(decision(id, { decision: 'tolak' })).rejects.toThrow(/review_decisions_item_uidx/);
    await decision(id, { item_ref: 'konten-2' });
    await expect(sql`DELETE FROM review_links WHERE id = ${id}`).rejects.toThrow(/violates foreign key/);
  });

  it('never deletes business records along with a client, a lead or a user', async () => {
    const leadId = await insert('leads', {
      client_id: clientId,
      title: 'Website',
      source: 'instagram',
      received_on: '2027-01-08',
    });
    await proposal({ lead_id: leadId });
    await expect(sql`DELETE FROM leads WHERE id = ${leadId}`).rejects.toThrow(/proposals/);
    await sql`DELETE FROM proposals`;
    await sql`DELETE FROM leads`;
    await link();
    await expect(sql`DELETE FROM clients WHERE id = ${clientId}`).rejects.toThrow(/review_links/);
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

  it('has the columns, types, defaults, keys and indexes that schema.ts describes', async () => {
    for (const table of TABLES) await expectAsDescribed(sql, table);
  });
});

describe.skipIf(!databaseUrl)('applying migration 0007', () => {
  afterAll(() => resetBusinessTestDatabase(databaseUrl));

  it('gives up quickly while someone writes to clients, and can be run again', async () => {
    await dropBusinessTestSchema(databaseUrl);
    await migrateThrough(databaseUrl, '0006');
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
    expect(applied[0]).toBe('0007_proposals_reviews.sql');
  }, 15_000);
});
