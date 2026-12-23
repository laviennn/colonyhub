import crypto from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, expect } from 'vitest';
import type { ClientInput, ContactInput, QuickLeadInput } from '@colonyhub/content/business';
import {
  createQuickLead,
  getPostgresDb,
  saveClient,
  saveContact,
  users,
  type Actor,
  type ClientRecord,
  type ContactRecord,
  type LeadRecord,
  type MutationResult,
} from '../../index';
import { resetBusinessTestDatabase } from '../testing';

export const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';

export const op = () => crypto.randomUUID();

/** The value of a mutation that must succeed. */
export async function done<T>(result: Promise<MutationResult<T>>): Promise<T> {
  const settled = await result;
  if (!settled.ok) throw new Error(`Refused: ${JSON.stringify(settled)}`);
  return settled.value;
}

export const refused = (code: string) => expect.objectContaining({ ok: false, reason: 'invalid', code });

export const quickLead = (overrides: Partial<QuickLeadInput> = {}): QuickLeadInput => ({
  clientName: 'PT Contoh Satu',
  contact: '0812-3456-7890',
  source: 'instagram',
  units: ['web-development'],
  need: 'Website perusahaan',
  nextActionOn: '2027-01-08',
  ...overrides,
});

export const clientInput = (overrides: Partial<ClientInput> = {}): ClientInput => ({
  name: 'PT Contoh Satu',
  kind: 'perusahaan',
  firstSource: 'instagram',
  ...overrides,
});

/** Resets the schema before each test, with two active users and one disabled one. */
export function useClientDatabase() {
  const state = {} as { sql: postgres.Sql; actor: Actor; other: Actor; disabledId: string };
  beforeAll(() => {
    state.sql = postgres(databaseUrl, { max: 3, onnotice: () => {} });
  });
  beforeEach(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    process.env.DATABASE_URL = databaseUrl;
    const rows = await getPostgresDb()
      .insert(users)
      .values(
        (['satu', 'dua', 'tiga'] as const).map((name) => ({
          email: `${name}@contoh.test`,
          passwordHash: 'x',
          displayName: name,
          status: name === 'tiga' ? ('disabled' as const) : ('active' as const),
        })),
      )
      .returning();
    const actorOf = (index: number): Actor => ({
      userId: rows[index]!.id,
      label: rows[index]!.email,
      correlationId: crypto.randomUUID(),
    });
    state.actor = actorOf(0);
    state.other = actorOf(1);
    state.disabledId = rows[2]!.id;
  });
  afterAll(async () => {
    delete process.env.DATABASE_URL;
    await state.sql.end();
  });

  return {
    state,
    addLead: (overrides: Partial<QuickLeadInput> = {}): Promise<LeadRecord> =>
      done(createQuickLead(quickLead(overrides), state.actor, op())),
    addClient: (overrides: Partial<ClientInput> = {}): Promise<ClientRecord> =>
      done(saveClient(clientInput(overrides), state.actor, op())),
    addContact: (clientId: string, overrides: Partial<ContactInput> = {}): Promise<ContactRecord> =>
      done(saveContact({ clientId, name: 'Budi Contoh', ...overrides }, state.actor, op())),

    /**
     * Holds the row of the client, starts the given writes one after the other, each when the one
     * before it waits, then lets go. So they really overlap and arrive in this order.
     */
    overlap: <T extends unknown[]>(clientId: string, ...starts: { [K in keyof T]: () => Promise<T[K]> }): Promise<T> =>
      overlapOn<T>('clients', clientId, ...starts),
    /** The same, holding one row of another table. */
    overlapOn,
  };

  async function overlapOn<T extends unknown[]>(
    table: 'clients' | 'team_members' | 'users',
    id: string,
    ...starts: { [K in keyof T]: () => Promise<T[K]> }
  ): Promise<T> {
    const { sql } = state;
    const holder = await sql.reserve();
    const running: Promise<unknown>[] = [];
    try {
      await holder`BEGIN`;
      await holder`SELECT 1 FROM ${sql(table)} WHERE id = ${id} FOR UPDATE`;
      for (const start of starts) {
        running.push(start());
        await expect
          .poll(async () => {
            const [row] = await sql`
              SELECT count(*)::int AS waiting FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`;
            return row!.waiting;
          }, { timeout: 5_000 })
          .toBe(running.length);
      }
    } finally {
      await holder`COMMIT`;
      holder.release();
    }
    return (await Promise.all(running)) as T;
  }
}
