import { drizzle } from 'drizzle-orm/postgres-js';
import { asc, eq } from 'drizzle-orm';
import postgres from 'postgres';
import { describe, expect, it } from 'vitest';
import type { BusinessProfileInput } from '@colonyhub/content/business';
import {
  BUSINESS_PROFILE_ENTITY_ID,
  businessAudit,
  getBusinessProfile,
  getPostgresDb,
  isUuid,
  nextDocumentNumber,
  saveBusinessProfile,
} from '../../index';
import * as schema from '../../schema';
import { databaseUrl, done, op, refused, useClientDatabase } from './client-fixtures';

const FIRST = { bank: 'Bank Contoh', number: '1234567890', holder: 'PT Contoh Satu' };
const SECOND = { bank: 'Bank Lain', number: '9876543210', holder: 'PT Contoh Satu' };
const input = (overrides: Partial<BusinessProfileInput> = {}): BusinessProfileInput => ({
  legalName: 'PT Contoh Satu',
  address: 'Jalan Contoh 1\nJakarta',
  email: 'tagihan@contoh.test',
  phone: '021 555 0100',
  taxId: null,
  bankAccounts: [FIRST],
  documentFooter: { id: 'Terima kasih.', en: 'Thank you.' },
  ...overrides,
});

describe.skipIf(!databaseUrl)('business profile', () => {
  const { state } = useClientDatabase();
  const save = (overrides: Partial<BusinessProfileInput>, expectedRevision: number, actor = state.actor) =>
    saveBusinessProfile(input(overrides), expectedRevision, actor, op(), { confirmBankChange: true });
  const saveUnconfirmed = (overrides: Partial<BusinessProfileInput>, expectedRevision: number) =>
    saveBusinessProfile(input(overrides), expectedRevision, state.actor, op());
  const auditRows = () =>
    getPostgresDb()
      .select()
      .from(businessAudit)
      .where(eq(businessAudit.entityType, 'business_profile'))
      .orderBy(asc(businessAudit.createdAt));

  it('does not exist until it is saved for the first time', async () => {
    expect(await getBusinessProfile()).toBeNull();
    const saved = await done(save({}, 0));
    expect(saved).toEqual({ ...input(), revision: 1 });
    expect(await getBusinessProfile()).toEqual(saved);
    expect(isUuid(BUSINESS_PROFILE_ENTITY_ID)).toBe(true);
    expect(await auditRows()).toMatchObject([
      { action: 'business_profile.create', entityId: BUSINESS_PROFILE_ENTITY_ID, actorId: state.actor.userId },
    ]);
  });

  it('refuses a first save that expects an earlier one', async () => {
    expect(await save({}, 1)).toEqual({ ok: false, reason: 'conflict', currentRevision: 0 });
    expect(await getBusinessProfile()).toBeNull();
  });

  it('lets one of two first saves at the same time win and tells the other', async () => {
    const results = await Promise.all([
      save({ legalName: 'PT Contoh Satu' }, 0),
      save({ legalName: 'PT Contoh Dua' }, 0, state.other),
    ]);
    const [winner] = results.filter((result) => result.ok);
    expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, reason: 'conflict', currentRevision: 1 }]);
    expect(await getBusinessProfile()).toEqual((winner as { value: unknown }).value);
    expect(await auditRows()).toHaveLength(1);
  });

  it('changes the revision it was shown and refuses an older one', async () => {
    await done(save({}, 0));
    expect(await done(save({ taxId: '01.234.567.8-901.000' }, 1))).toMatchObject({ revision: 2 });
    expect(await save({ legalName: 'PT Lama' }, 1)).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
    const both = await Promise.all([save({ phone: '021 1111' }, 2), save({ phone: '021 2222' }, 2)]);
    expect(both.filter((result) => result.ok)).toHaveLength(1);
    expect(both.find((result) => !result.ok)).toMatchObject({ reason: 'conflict', currentRevision: 3 });
    expect(await getBusinessProfile()).toMatchObject({ legalName: 'PT Contoh Satu', revision: 3 });
  });

  it('answers a repeated save with the first result', async () => {
    const operationId = op();
    const confirmed = { confirmBankChange: true };
    const send = () => saveBusinessProfile(input(), 0, state.actor, operationId, confirmed);
    const [first, second] = await Promise.all([send(), send()]);
    expect([first, second].map((result) => result.ok && result.replayed).sort()).toEqual([false, true]);
    expect(await getBusinessProfile()).toMatchObject({ revision: 1 });
    expect(await saveBusinessProfile(input({ phone: '021 9999' }), 0, state.actor, operationId, confirmed)).toEqual(
      refused('operation_reused'),
    );
    // Without the confirmation it is another request.
    expect(await saveBusinessProfile(input(), 0, state.actor, operationId)).toEqual(refused('operation_reused'));
  });

  it('changes a bank account only when that is confirmed', async () => {
    const unconfirmed = refused('bank_change_unconfirmed');
    expect(await saveUnconfirmed({}, 0)).toEqual(unconfirmed);
    expect(await getBusinessProfile()).toBeNull();
    expect(await auditRows()).toEqual([]);

    await done(save({ bankAccounts: [FIRST, SECOND] }, 0));
    const typo = { ...SECOND, number: '9876543211' };
    for (const bankAccounts of [[FIRST, typo], [FIRST], [], [FIRST, SECOND, { ...FIRST, bank: 'Bank Baru' }]]) {
      expect(await saveUnconfirmed({ bankAccounts }, 1)).toEqual(unconfirmed);
    }
    expect(await getBusinessProfile()).toMatchObject({ bankAccounts: [FIRST, SECOND], revision: 1 });
    expect(await auditRows()).toHaveLength(1);
    // Someone who saw an older profile is told that first.
    expect(await saveUnconfirmed({ bankAccounts: [typo] }, 0)).toMatchObject({ reason: 'conflict', currentRevision: 1 });
    await done(save({ bankAccounts: [FIRST, typo] }, 1));
    expect(await getBusinessProfile()).toMatchObject({ bankAccounts: [FIRST, typo], revision: 2 });
  });

  it('needs no confirmation when the accounts stay the same, in any order', async () => {
    await done(saveUnconfirmed({ bankAccounts: [] }, 0));
    await done(save({ bankAccounts: [FIRST, SECOND] }, 1));
    await done(saveUnconfirmed({ bankAccounts: [FIRST, SECOND], phone: '021 555 0101' }, 2));
    await done(saveUnconfirmed({ bankAccounts: [SECOND, FIRST] }, 3));
    expect(await getBusinessProfile()).toMatchObject({ bankAccounts: [SECOND, FIRST], revision: 4 });
  });

  it('names no field in the audit that the first save left empty', async () => {
    await done(saveUnconfirmed({ bankAccounts: [], documentFooter: { id: '', en: '' } }, 0));
    expect((await auditRows())[0]!.fields).toEqual(['legalName', 'address', 'email', 'phone']);
  });

  it('audits the names of the changed fields only', async () => {
    await done(save({}, 0));
    await done(save({}, 1));
    await done(save({ bankAccounts: [FIRST, SECOND], phone: '021 555 0101' }, 2));
    await done(save({ bankAccounts: [FIRST, SECOND], phone: '021 555 0101', documentFooter: { id: '', en: '' } }, 3));
    const rows = await auditRows();
    expect(rows.map(({ action, fields }) => [action, fields])).toEqual([
      ['business_profile.create', ['legalName', 'address', 'email', 'phone', 'bankAccounts', 'documentFooter']],
      // Nothing changed, also when Postgres gives the keys back in another order.
      ['business_profile.update', []],
      ['business_profile.update', ['phone', 'bankAccounts']],
      ['business_profile.update', ['documentFooter']],
    ]);
    const all = JSON.stringify([
      await state.sql`SELECT * FROM business_audit`,
      await state.sql`SELECT * FROM business_operations`,
    ]);
    for (const secret of [FIRST.number, SECOND.number, 'PT Contoh Satu', '021 555']) expect(all).not.toContain(secret);
  });
});

describe.skipIf(!databaseUrl)('nextDocumentNumber', () => {
  const { state } = useClientDatabase();
  const inTransaction = (kind: 'PRO' | 'INV', year: number) =>
    getPostgresDb().transaction((tx) => nextDocumentNumber(tx, kind, year));
  const range = (count: number) =>
    Array.from({ length: count }, (_, index) => `PRO-2027-${String(index + 1).padStart(4, '0')}`);

  it('gives 20 transactions at the same time 20 numbers in a row', async () => {
    // The app itself has five connections, so with those only five would really overlap.
    const client = postgres(databaseUrl, { max: 20, onnotice: () => {} });
    const db = drizzle(client, { schema });
    try {
      let arrived = 0;
      let everyoneIsHere!: () => void;
      const start = new Promise<void>((resolve) => (everyoneIsHere = resolve));
      const numbers = await Promise.all(
        Array.from({ length: 20 }, () =>
          db.transaction(async (tx) => {
            await tx.execute('SELECT 1');
            if (++arrived === 20) everyoneIsHere();
            await start;
            return nextDocumentNumber(tx, 'PRO', 2027);
          }),
        ),
      );
      expect(numbers.sort()).toEqual(range(20));
    } finally {
      await client.end();
    }
  });

  it('leaves no gap when a transaction is rolled back, also for one that was waiting', async () => {
    const attempt = (fails: boolean) =>
      getPostgresDb()
        .transaction(async (tx) => {
          const number = await nextDocumentNumber(tx, 'PRO', 2027);
          await tx.execute('SELECT pg_sleep(0.02)');
          if (fails) throw new Error('dibatalkan');
          return number;
        })
        .catch(() => null);
    // The very first one fails too, when there is no counter yet.
    const numbers = await Promise.all([true, false, true, false, false, true, false].map(attempt));
    expect(numbers.filter(Boolean).sort()).toEqual(range(4));
    expect(await inTransaction('PRO', 2027)).toBe('PRO-2027-0005');
  });

  it('starts at 0001 for every kind and year and goes on after 9999', async () => {
    expect(await inTransaction('PRO', 2027)).toBe('PRO-2027-0001');
    expect(await inTransaction('INV', 2027)).toBe('INV-2027-0001');
    expect(await inTransaction('PRO', 2028)).toBe('PRO-2028-0001');
    expect(await inTransaction('PRO', 2027)).toBe('PRO-2027-0002');
    await state.sql`UPDATE document_counters SET last_no = 9999 WHERE kind = 'INV'`;
    expect(await inTransaction('INV', 2027)).toBe('INV-2027-10000');
  });

  it('refuses a year that cannot be right', async () => {
    for (const year of [27, 1999, 2101, 2027.5, Number.NaN]) {
      await expect(inTransaction('PRO', year), String(year)).rejects.toThrow(RangeError);
    }
  });
});
