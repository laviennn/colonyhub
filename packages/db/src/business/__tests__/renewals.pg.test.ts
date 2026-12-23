import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { RenewalInput } from '@colonyhub/content/business';
import {
  businessAudit,
  extendRenewal,
  getClient,
  getPostgresDb,
  getRenewal,
  LIST_LIMIT,
  listRenewals,
  renewals,
  saveRenewal,
} from '../../index';
import { databaseUrl, done, op, refused, useClientDatabase } from './client-fixtures';

describe.skipIf(!databaseUrl)('renewals', () => {
  const { state, addClient, overlap } = useClientDatabase();
  const input = (overrides: Partial<RenewalInput> = {}): RenewalInput => ({
    clientId: null,
    kind: 'domain',
    name: 'contoh.test',
    expiresOn: '2027-06-01',
    payer: 'klien',
    ...overrides,
  });
  const add = (overrides: Partial<RenewalInput> = {}) => done(saveRenewal(input(overrides), state.actor, op()));
  const save = (id: string, expectedRevision: number | undefined, overrides: Partial<RenewalInput> = {}) =>
    saveRenewal({ ...input(overrides), id, expectedRevision }, state.actor, op());
  const extend = (id: string, newExpiresOn: string, revision: number, actor = state.actor) =>
    extendRenewal(id, newExpiresOn, revision, actor, op());

  it('stores a renewal of colonyhub itself with the defaults', async () => {
    expect(await add()).toMatchObject({
      clientId: null,
      cost: null,
      autoRenew: false,
      remindDays: [30, 14, 7],
      status: 'aktif',
      revision: 1,
    });
  });

  it('reads one renewal with the name of its client, and nothing for an id that is not there', async () => {
    const own = await add();
    const client = await addClient();
    const theirs = await add({ clientId: client.id });
    expect(await getRenewal(own.id)).toMatchObject({ id: own.id, clientName: null });
    expect(await getRenewal(theirs.id)).toMatchObject({ id: theirs.id, clientName: client.name });
    expect(await getRenewal(client.id)).toBeNull();
    expect(await getRenewal('bukan-id')).toBeNull();
  });

  it('keeps the cost when it is left out and clears it when it is null', async () => {
    const { id } = await add({ cost: 250_000 });
    expect(await done(save(id, 1, { name: 'baru.test' }))).toMatchObject({ name: 'baru.test', cost: 250_000 });
    expect(await done(save(id, 2, { name: 'baru.test', cost: null }))).toMatchObject({ cost: null, revision: 3 });
    expect(await save(id, 1)).toEqual({ ok: false, reason: 'conflict', currentRevision: 3 });
    expect(await save(id, undefined)).toEqual({ ok: false, reason: 'conflict', currentRevision: 3 });
  });

  it('extends to a later date only and keeps the old date in the audit', async () => {
    const { id } = await add();
    expect(await extend(id, '2027-06-01', 1)).toEqual(refused('not_later'));
    expect(await extend(id, '2027-05-31', 1)).toEqual(refused('not_later'));
    expect(await done(extend(id, '2028-06-01', 1))).toMatchObject({ expiresOn: '2028-06-01', revision: 2 });
    const [entry] = await getPostgresDb().select().from(businessAudit).where(eq(businessAudit.action, 'renewal.extend'));
    expect(entry).toMatchObject({ entityId: id, fields: ['expiresOn', 'expiresOn.old:2027-06-01'] });
  });

  it('extends once when two people do it at the same time', async () => {
    const { id: clientId } = await addClient();
    const { id } = await add({ clientId });
    const results = await overlap(
      clientId,
      () => extend(id, '2028-06-01', 1),
      () => extend(id, '2029-06-01', 1, state.other),
    );
    expect(results).toMatchObject([{ ok: true }, { ok: false, reason: 'conflict', currentRevision: 2 }]);
    expect((await getClient(clientId))!.renewals).toMatchObject([{ expiresOn: '2028-06-01' }]);
  });

  it('moves two renewals between two clients in opposite directions without a deadlock', async () => {
    const [one, two] = [await addClient(), await addClient()];
    const [a, b] = [await add({ clientId: one.id }), await add({ clientId: two.id })];
    for (let revision = 1; revision <= 10; revision += 1) {
      const [toA, toB] = revision % 2 ? [two.id, one.id.toUpperCase()] : [one.id, two.id];
      const results = await Promise.all([save(a.id, revision, { clientId: toA }), save(b.id, revision, { clientId: toB })]);
      expect(results.map((result) => result.ok)).toEqual([true, true]);
    }
  });

  it('answers not_found for an unknown client or renewal', async () => {
    const missing = { ok: false, reason: 'not_found' };
    expect(await saveRenewal(input({ clientId: crypto.randomUUID() }), state.actor, op())).toEqual(missing);
    expect(await save(crypto.randomUUID(), 1)).toEqual(missing);
    expect(await extend('bukan-uuid', '2028-06-01', 1)).toEqual(missing);
  });

  it('lists active ones by date with the name of the client', async () => {
    const { id: clientId } = await addClient();
    await add({ clientId, name: 'klien.test', expiresOn: '2027-03-01' });
    await add({ name: 'nanti.test', expiresOn: '2027-04-01' });
    await add({ name: 'berhenti.test', expiresOn: '2026-01-01', status: 'dihentikan' });
    const names = async (filter?: Parameters<typeof listRenewals>[0]) =>
      (await listRenewals(filter)).items.map(({ name, clientName }) => [name, clientName]);
    expect(await names()).toEqual([
      ['klien.test', 'PT Contoh Satu'],
      ['nanti.test', null],
      ['berhenti.test', null],
    ]);
    expect(await names({ clientId })).toEqual([['klien.test', 'PT Contoh Satu']]);
    expect(await names({ before: '2027-03-01' })).toEqual([['berhenti.test', null]]);
  });

  it('gives nothing for a client id or a date that is not one', async () => {
    await add();
    for (const filter of [{ clientId: 'bukan-uuid' }, { before: 'besok' }, { before: '2027-02-30' }]) {
      expect(await listRenewals(filter)).toEqual({ items: [], limitReached: false });
    }
  });

  it('takes ids in capitals and audits them as they are stored', async () => {
    const { id: clientId } = await addClient();
    const { id } = await add({ clientId });
    await done(save(id.toUpperCase(), 1, { clientId: clientId.toUpperCase(), name: 'baru.test' }));
    await done(extend(id.toUpperCase(), '2028-06-01', 2));
    const entries = await getPostgresDb().select().from(businessAudit).where(eq(businessAudit.entityId, id));
    expect(entries.map(({ action, fields }) => [action, fields]).sort()).toEqual([
      ['renewal.create', []],
      ['renewal.extend', ['expiresOn', 'expiresOn.old:2027-06-01']],
      ['renewal.update', ['name']],
    ]);
  });

  it('says when there are more renewals than it gives', async () => {
    await getPostgresDb()
      .insert(renewals)
      .values(Array.from({ length: LIST_LIMIT + 1 }, () => ({ ...input(), clientId: null })));
    const { items, limitReached } = await listRenewals();
    expect([items.length, limitReached]).toEqual([LIST_LIMIT, true]);
  });
});
