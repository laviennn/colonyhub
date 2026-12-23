import crypto from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { todayJakarta, type AccessRecordInput } from '@colonyhub/content/business';
import {
  addLeadActivity,
  anonymizeClient,
  businessAudit,
  businessOperations,
  clientAccessRecords,
  clientContacts,
  clients,
  createQuickLead,
  extendRenewal,
  findPossibleDuplicates,
  getClient,
  getPostgresDb,
  leadSourceFunnel,
  LIST_LIMIT,
  listClients,
  listLeads,
  listRenewals,
  revokeAccessRecord,
  saveAccessRecord,
  saveClient,
  saveContact,
  saveRenewal,
  updateLead,
  type MutationResult,
} from '../../index';
import { clientInput, databaseUrl, done, op, quickLead, refused, useClientDatabase } from './client-fixtures';

const today = todayJakarta();

describe.skipIf(!databaseUrl)('clients', () => {
  const { state, addLead, addClient, addContact, overlap } = useClientDatabase();
  const db = () => getPostgresDb();
  const setClient = (id: string, values: Partial<typeof clients.$inferInsert>) =>
    db().update(clients).set(values).where(eq(clients.id, id));

  describe('saveClient', () => {
    it('creates a client with the defaults and today as its last activity', async () => {
      expect(await addClient({ notes: 'Catatan contoh' })).toMatchObject({
        name: 'PT Contoh Satu',
        stage: 'prospek',
        locale: 'id',
        notes: 'Catatan contoh',
        lastActivityOn: today,
        revision: 1,
      });
    });

    it('keeps a field that is left out and clears one that is null', async () => {
      const { id } = await addClient({ stage: 'klien', industry: 'Kuliner', notes: 'Catatan contoh' });
      const saved = await done(
        saveClient({ ...clientInput({ name: 'PT Contoh Dua', notes: null }), id, expectedRevision: 1 }, state.actor, op()),
      );
      expect(saved).toMatchObject({ name: 'PT Contoh Dua', stage: 'klien', industry: 'Kuliner', notes: null, revision: 2 });
      const [entry] = await db().select().from(businessAudit).where(eq(businessAudit.action, 'client.update'));
      expect(entry).toMatchObject({ entityId: id, fields: ['name', 'notes'] });
    });

    it('refuses an old or missing revision and an unknown client', async () => {
      const { id } = await addClient();
      const save = (target: string, expectedRevision?: number) =>
        saveClient({ ...clientInput(), id: target, expectedRevision }, state.actor, op());
      await done(save(id, 1));
      expect(await save(id, 1)).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
      expect(await save(id)).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
      expect(await save(crypto.randomUUID(), 1)).toEqual({ ok: false, reason: 'not_found' });
      expect(await save('bukan-uuid', 1)).toEqual({ ok: false, reason: 'not_found' });
    });

    it('refuses an owner who does not exist or is disabled, but keeps one who was disabled later', async () => {
      const save = (ownerId: string) => saveClient(clientInput({ ownerId }), state.actor, op());
      expect(await save(crypto.randomUUID())).toEqual(refused('owner_not_found'));
      expect(await save(state.disabledId)).toEqual(refused('owner_not_found'));
      const { id } = await addClient({ ownerId: state.other.userId });
      await state.sql`UPDATE users SET status = 'disabled' WHERE id = ${state.other.userId}`;
      const again = { ...clientInput({ ownerId: state.other.userId }), id, expectedRevision: 1 };
      expect((await saveClient(again, state.actor, op())).ok).toBe(true);
    });

    it('clears the owner with null and keeps it when it is left out', async () => {
      const { id } = await addClient({ ownerId: state.other.userId!.toUpperCase() });
      const save = (ownerId: string | null | undefined, expectedRevision: number) =>
        done(saveClient({ ...clientInput({ ownerId }), id, expectedRevision }, state.actor, op()));
      expect((await save(undefined, 1)).ownerId).toBe(state.other.userId);
      expect((await save(null, 2)).ownerId).toBeNull();
    });

    it('answers a retry with the same record and refuses the operation id for another client', async () => {
      const operationId = op();
      const first = await done(saveClient(clientInput(), state.actor, operationId));
      expect(await saveClient(clientInput(), state.actor, operationId)).toMatchObject({
        replayed: true,
        value: { id: first.id },
      });
      const other = saveClient({ ...clientInput(), id: first.id, expectedRevision: 1 }, state.actor, operationId);
      expect(await other).toEqual(refused('operation_reused'));
      expect(await db().$count(clients)).toBe(1);
    });
  });

  describe('saveContact', () => {
    const primaries = async (clientId: string) =>
      (await getClient(clientId))!.contacts.filter((contact) => contact.isPrimary).map((contact) => contact.name);

    it('makes the first contact primary, and moves the mark when another one gets it', async () => {
      const { id } = await addClient();
      const first = await addContact(id, { name: 'Budi Contoh', isPrimary: false });
      expect(first.isPrimary).toBe(true);
      expect((await addContact(id, { name: 'Sari Contoh' })).isPrimary).toBe(false);
      await addContact(id, { name: 'Tono Contoh', isPrimary: true });
      expect(await primaries(id)).toEqual(['Tono Contoh']);
      // The form that still shows Budi as primary is out of date now.
      const stale = { clientId: id, id: first.id, name: 'Budi Contoh', isPrimary: true, expectedRevision: 1 };
      expect(await saveContact(stale, state.actor, op())).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
    });

    it('does not leave a client without a primary contact', async () => {
      const { id } = await addClient();
      const { id: contactId } = await addContact(id);
      const save = (isPrimary?: boolean) =>
        saveContact(
          { clientId: id, id: contactId, name: 'Budi Contoh', email: 'budi@contoh.test', isPrimary, expectedRevision: 1 },
          state.actor,
          op(),
        );
      expect(await save(false)).toEqual(refused('primary_contact_required'));
      expect(await done(save())).toMatchObject({ isPrimary: true, email: 'budi@contoh.test', revision: 2 });
    });

    it('ends with one primary contact when two people set one at the same time', async () => {
      const { id } = await addClient();
      await addContact(id, { name: 'Lama Contoh' });
      const [budi, sari] = [await addContact(id, { name: 'Budi Contoh' }), await addContact(id, { name: 'Sari Contoh' })];
      const mark = (contact: typeof budi, actor = state.actor) => () =>
        saveContact({ clientId: id, id: contact.id, name: contact.name, isPrimary: true, expectedRevision: 1 }, actor, op());
      const results = await overlap(id, mark(budi), mark(sari, state.other));
      expect(results.map((result) => result.ok)).toEqual([true, true]);
      expect(await primaries(id)).toHaveLength(1);
    });

    it('ends with one primary contact when the first two contacts arrive at the same time', async () => {
      const { id } = await addClient();
      const add = (name: string) => () => saveContact({ clientId: id, name, isPrimary: true }, state.actor, op());
      const results = await overlap(id, add('Budi Contoh'), add('Sari Contoh'));
      expect(results.map((result) => result.ok)).toEqual([true, true]);
      expect(await primaries(id)).toHaveLength(1);
    });

    it('counts a new contact as activity, not a changed one', async () => {
      const { id } = await addClient();
      await setClient(id, { lastActivityOn: '2026-01-05' });
      const { id: contactId } = await addContact(id);
      expect((await getClient(id))!.client.lastActivityOn).toBe(today);
      await setClient(id, { lastActivityOn: '2026-01-05' });
      const change = { clientId: id, id: contactId, name: 'Budi C.', expectedRevision: 1 };
      await done(saveContact(change, state.actor, op()));
      expect((await getClient(id))!.client.lastActivityOn).toBe('2026-01-05');
    });

    it('takes ids in capitals', async () => {
      const { id } = await addClient();
      const contact = await addContact(id);
      const change = { clientId: id.toUpperCase(), id: contact.id.toUpperCase(), name: 'Sari Contoh', expectedRevision: 1 };
      expect(await done(saveContact(change, state.actor, op()))).toMatchObject({ id: contact.id, name: 'Sari Contoh' });
    });

    it('does not reach a contact through another client', async () => {
      const [one, two] = [await addClient(), await addClient()];
      const contact = await addContact(one.id);
      const change = { clientId: two.id, id: contact.id, name: 'Lain', expectedRevision: 1 };
      expect(await saveContact(change, state.actor, op())).toEqual({ ok: false, reason: 'not_found' });
    });
  });

  describe('findPossibleDuplicates', () => {
    it('finds a number that was written down as 0812', async () => {
      const lead = await addLead({ contact: '0812-3456-7890' });
      expect(await findPossibleDuplicates({ whatsappDigits: '6281234567890' })).toEqual([
        { clientId: lead.clientId, clientName: 'PT Contoh Satu', reason: 'whatsapp' },
      ]);
    });

    it('finds an email in any capitals and a name without its legal form', async () => {
      const lead = await addLead({ contact: 'Halo@Contoh.test' });
      expect(await findPossibleDuplicates({ email: 'HALO@contoh.test' })).toMatchObject([{ reason: 'email' }]);
      expect(await findPossibleDuplicates({ name: 'contoh  satu, PT.' })).toEqual([
        { clientId: lead.clientId, clientName: 'PT Contoh Satu', reason: 'nama' },
      ]);
    });

    it('names each client once, the strongest reason first', async () => {
      const byName = await addLead({ contact: 'satu@contoh.test' });
      const byEmail = await addLead({ contact: 'dua@contoh.test' });
      await addContact(byEmail.clientId, { whatsappDigits: '6281234567890' });
      const found = await findPossibleDuplicates({
        email: 'dua@contoh.test',
        whatsappDigits: '6281234567890',
        name: 'PT Contoh Satu',
      });
      expect(found.map(({ clientId, reason }) => [clientId, reason])).toEqual([
        [byEmail.clientId, 'email'],
        [byName.clientId, 'nama'],
      ]);
    });

    it('finds nothing without something to compare, and no anonymized client', async () => {
      const lead = await addLead({ clientName: 'PT' });
      for (const input of [{}, { name: 'CV' }, { name: ' . ' }, { email: '', whatsappDigits: '', name: '' }]) {
        expect(await findPossibleDuplicates(input)).toEqual([]);
      }
      await done(anonymizeClient(lead.clientId, state.actor, op()));
      expect(await findPossibleDuplicates({ name: 'Klien terhapus' })).toEqual([]);
    });
  });

  describe('listClients', () => {
    const names = async (filter: Parameters<typeof listClients>[0]) =>
      (await listClients(filter)).items.map((client) => client.name);

    it('shows the primary contact and the number of open leads', async () => {
      const lead = await addLead();
      const closed = await addLead({ clientId: lead.clientId });
      await done(updateLead(closed.id, { stage: 'kalah', lostReason: 'Anggaran' }, 1, state.actor, op()));
      await addContact(lead.clientId, { name: 'Kedua Contoh' });
      await addClient({ name: 'Toko Contoh' });
      const { items, limitReached } = await listClients();
      expect(limitReached).toBe(false);
      expect(items).toMatchObject([
        { name: 'PT Contoh Satu', openLeads: 1, primaryContact: { whatsappDigits: '6281234567890' } },
        { name: 'Toko Contoh', openLeads: 0, primaryContact: null },
      ]);
    });

    it('searches the names of clients and contacts, taking % and _ literally', async () => {
      const { id } = await addClient({ name: 'Diskon 50% Contoh' });
      await addContact(id, { name: 'Sari_Contoh' });
      await addClient({ name: 'Toko 500 Contoh' });
      expect(await names({ q: 'diskon' })).toEqual(['Diskon 50% Contoh']);
      expect(await names({ q: '50%' })).toEqual(['Diskon 50% Contoh']);
      expect(await names({ q: 'sari_c' })).toEqual(['Diskon 50% Contoh']);
      expect(await names({ q: '_' })).toEqual(['Diskon 50% Contoh']);
      await addContact(id, { name: 'Tono Contoh', email: 'tono@surat.test' });
      expect(await names({ q: 'Tono@Surat' })).toEqual(['Diskon 50% Contoh']);
      expect(await names({ q: '\\' })).toEqual([]);
      expect(await names({ q: '\0' })).toHaveLength(2);
      expect(await names({ q: '  ' })).toHaveLength(2);
    });

    it.each(['0812-3456', '+62 812 3456 7890', '62 0812', '7890', '(0812) 3456'])('finds the number %s', async (q) => {
      await addLead();
      await addClient({ name: 'Toko Contoh' });
      expect(await names({ q })).toEqual(['PT Contoh Satu']);
    });

    it('gives prospects without activity since a date, the longest quiet first', async () => {
      const dates = { Batas: '2026-01-08', Lama: '2025-06-01', Baru: '2026-01-09', Klien: '2025-06-01', Hapus: '2025-06-01' };
      for (const [name, lastActivityOn] of Object.entries(dates)) {
        const { id } = await addClient({ name, stage: name === 'Klien' ? 'klien' : 'prospek' });
        await setClient(id, { lastActivityOn, anonymizedAt: name === 'Hapus' ? new Date() : null });
      }
      expect(await names({ inactiveSince: '2026-01-08' })).toEqual(['Lama', 'Batas']);
      expect(await names({ inactiveSince: '2026-01-08', stage: 'klien' })).toEqual([]);
      expect(await names({ stage: 'klien' })).toEqual(['Klien']);
    });

    it('also gives archived clients who never became one', async () => {
      const archive = async (clientId: string) => {
        const { client } = (await getClient(clientId))!;
        const input = { ...clientInput({ name: client.name, stage: 'arsip' }), id: clientId, expectedRevision: client.revision };
        await done(saveClient(input, state.actor, op()));
        await setClient(clientId, { lastActivityOn: '2025-06-01' });
      };
      const lost = await addLead({ clientName: 'Kalah' });
      await done(updateLead(lost.id, { stage: 'kalah', lostReason: 'Anggaran' }, 1, state.actor, op()));
      const won = await addLead({ clientName: 'Menang' });
      await done(updateLead(won.id, { stage: 'menang' }, 1, state.actor, op()));
      const byHand = await addClient({ name: 'Klien lama', stage: 'klien' });
      const quiet = await addClient({ name: 'Tanpa prospek' });
      for (const id of [lost.clientId, won.clientId, byHand.id, quiet.id]) await archive(id);
      expect(await names({ inactiveSince: '2026-01-08' })).toEqual(['Kalah', 'Tanpa prospek']);
      expect(await names({ inactiveSince: '2026-01-08', stage: 'arsip' })).toEqual(['Kalah', 'Tanpa prospek']);
      expect(await names({ inactiveSince: '2026-01-08', stage: 'prospek' })).toEqual([]);
    });

    it.each(['kemarin', '2026-02-30', '0000-01-01'])('gives nothing for the date %s', async (inactiveSince) => {
      await addClient();
      expect(await listClients({ inactiveSince })).toEqual({ items: [], limitReached: false });
    });

    it('says when there are more clients than it gives', async () => {
      const addMany = (total: number) => state.sql`
        INSERT INTO clients (name, kind, first_source, last_activity_on)
        SELECT 'Contoh ' || n, 'perusahaan', 'lainnya', '2027-01-08' FROM generate_series(1, ${total}::int) n`;
      await addMany(LIST_LIMIT);
      expect(await listClients()).toMatchObject({ limitReached: false });
      await addMany(1);
      const { items, limitReached } = await listClients();
      expect([items.length, limitReached]).toEqual([LIST_LIMIT, true]);
    });
  });

  describe('access records', () => {
    const access = (clientId: string, overrides: Partial<AccessRecordInput> = {}): AccessRecordInput => ({
      clientId,
      serviceName: 'Hosting contoh',
      holderName: 'Budi Contoh',
      grantedOn: '2026-01-10',
      ...overrides,
    });
    const revokes = () => db().select().from(businessAudit).where(eq(businessAudit.action, 'access.revoke'));

    it('stores a record and revokes it once, whatever is sent afterwards', async () => {
      const { id: clientId } = await addClient();
      const { id } = await done(saveAccessRecord(access(clientId), state.actor, op()));
      const revoke = (revokedOn: string) => revokeAccessRecord(id, revokedOn, state.actor, op());
      expect(await revoke('2026-01-09')).toEqual(refused('revoked_before_granted'));
      expect(await revoke('2099-01-01')).toEqual(refused('date_in_future'));
      expect(await done(revoke('2026-02-01'))).toMatchObject({ holderName: 'Budi Contoh', revokedOn: '2026-02-01' });
      expect(await done(revoke('2026-02-01'))).toMatchObject({ revokedOn: '2026-02-01' });
      expect(await revoke('2026-03-01')).toEqual(refused('already_revoked'));
      expect((await getClient(clientId))!.accessRecords).toMatchObject([{ id, revokedOn: '2026-02-01' }]);
      expect(await revokes()).toHaveLength(1);
    });

    it('refuses a granted date in the future, because it could never be revoked', async () => {
      const { id: clientId } = await addClient();
      const save = (grantedOn: string) => saveAccessRecord(access(clientId, { grantedOn }), state.actor, op());
      expect(await save('2062-01-10')).toEqual(refused('date_in_future'));
      expect((await save(today)).ok).toBe(true);
    });

    it('audits the id as it is stored when it was sent in capitals', async () => {
      const { id: clientId } = await addClient();
      const { id } = await done(saveAccessRecord(access(clientId.toUpperCase()), state.actor, op()));
      await done(revokeAccessRecord(id.toUpperCase(), '2026-02-01', state.actor, op()));
      expect(await revokes()).toMatchObject([{ entityId: id }]);
    });

    it('lets one of two simultaneous revokes win', async () => {
      const { id: clientId } = await addClient();
      const { id } = await done(saveAccessRecord(access(clientId), state.actor, op()));
      const [first, second] = await overlap(
        clientId,
        () => revokeAccessRecord(id, '2026-02-01', state.actor, op()),
        () => revokeAccessRecord(id, '2026-02-02', state.other, op()),
      );
      expect(first).toMatchObject({ ok: true, value: { revokedOn: '2026-02-01' } });
      expect(second).toEqual(refused('already_revoked'));
      expect(await revokes()).toHaveLength(1);
    });

    it('answers not_found for an unknown client or record', async () => {
      const missing = { ok: false, reason: 'not_found' };
      expect(await saveAccessRecord(access(crypto.randomUUID()), state.actor, op())).toEqual(missing);
      expect(await revokeAccessRecord(crypto.randomUUID(), '2026-02-01', state.actor, op())).toEqual(missing);
    });
  });

  describe('anonymizeClient', () => {
    /** Every text about the client carries one of these, so nothing can be left behind unnoticed. */
    const MARKS = ['rahasia', '81234567890'];
    const range = { from: today.slice(0, 7), to: today.slice(0, 7) };

    async function fullClient() {
      const { actor } = state;
      const lead = await addLead({
        clientName: 'PT Rahasia',
        sourceDetail: 'Rahasia sumber',
        need: 'Rahasia kebutuhan',
        contact: '0812-3456-7890',
      });
      const { clientId } = lead;
      await done(
        saveClient(
          {
            ...clientInput({ name: 'PT Rahasia', industry: 'Rahasia', website: 'https://rahasia.test' }),
            billingName: 'Rahasia',
            billingAddress: 'Jalan Rahasia',
            taxId: 'rahasia-1',
            firstSourceDetail: 'Rahasia',
            notes: 'Rahasia',
            ownerId: actor.userId,
            id: clientId,
            expectedRevision: 1,
          },
          actor,
          op(),
        ),
      );
      const contact = await addContact(clientId, { name: 'Rahasia Dua', email: 'rahasia@contoh.test', roleTitle: 'Rahasia' });
      const activity = await done(
        addLeadActivity(lead.id, { happenedOn: today, channel: 'telepon', summary: 'Rahasia' }, actor, op()),
      );
      await done(updateLead(lead.id, { nextAction: 'Rahasia', ownerId: actor.userId }, 1, actor, op()));
      await done(updateLead(lead.id, { stage: 'proposal' }, 2, actor, op()));
      await done(updateLead(lead.id, { stage: 'kalah', lostReason: 'Rahasia' }, 3, actor, op()));
      const won = await addLead({ clientId, clientName: 'PT Rahasia', need: 'Rahasia lain' });
      await done(updateLead(won.id, { stage: 'menang' }, 1, actor, op()));
      const access = await done(
        saveAccessRecord(
          {
            clientId,
            serviceName: 'Akun rahasia',
            accountHint: 'rahasia@contoh.test',
            holderName: 'Rahasia Tiga',
            vaultReference: 'Rahasia',
            grantedOn: '2026-01-10',
          },
          actor,
          op(),
        ),
      );
      const renewal = await done(
        saveRenewal(
          { clientId, kind: 'domain', name: 'rahasia.test', vendor: 'Rahasia', expiresOn: '2027-06-01', cost: 250_000, payer: 'klien' },
          actor,
          op(),
        ),
      );
      await done(extendRenewal(renewal.id, '2028-06-01', 1, actor, op()));
      return { clientId, lead, contact, activity, access, renewal };
    }

    /** Every row of every table, as text. */
    async function everythingStored(): Promise<string> {
      const tables = await state.sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
      const dumps = await Promise.all(
        tables.map(({ tablename }) => state.sql`SELECT ${tablename} AS name, to_jsonb(t) AS row FROM ${state.sql(tablename)} t`),
      );
      return JSON.stringify(dumps.flat()).toLowerCase();
    }

    it('from the inactive list only takes someone who would still be on it', async () => {
      const inactiveSince = '2026-01-08';
      const fromList = (id: string, operationId = op()) => anonymizeClient(id, state.actor, operationId, { inactiveSince });
      const quiet = await addClient({ name: 'Diam' });
      const busy = await addClient({ name: 'Aktif' });
      const former = await addClient({ name: 'Bekas klien', stage: 'klien' });
      const won = await addLead({ clientName: 'Pernah menang' });
      await done(updateLead(won.id, { stage: 'menang' }, 1, state.actor, op()));
      for (const id of [quiet.id, former.id, won.clientId]) await setClient(id, { lastActivityOn: inactiveSince });
      await setClient(busy.id, { lastActivityOn: '2026-01-09' });
      for (const id of [former.id, won.clientId]) await setClient(id, { stage: 'arsip' });

      for (const id of [busy.id, former.id, won.clientId]) {
        expect(await fromList(id)).toEqual(refused('not_inactive'));
        expect((await getClient(id))!.client.anonymizedAt).toBeNull();
      }
      const operationId = op();
      await done(fromList(quiet.id, operationId));
      expect((await getClient(quiet.id))!.client.anonymizedAt).not.toBeNull();
      // The date is not part of the request, so a retry on the next day is still the same one.
      expect(await anonymizeClient(quiet.id, state.actor, operationId, { inactiveSince: '2026-01-09' })).toMatchObject({
        ok: true,
        replayed: true,
      });
    });

    it('from the inactive list waits for an activity that is being written down, then refuses', async () => {
      const lead = await addLead();
      await setClient(lead.clientId, { lastActivityOn: '2025-06-01' });
      const results = await overlap(
        lead.clientId,
        () => addLeadActivity(lead.id, { happenedOn: today, channel: 'email', summary: 'Baru' }, state.other, op()),
        () => anonymizeClient(lead.clientId, state.actor, op(), { inactiveSince: '2026-01-08' }),
      );
      expect(results).toMatchObject([{ ok: true }, { ok: false, code: 'not_inactive' }]);
    });

    it('leaves nothing about the client behind in any table', async () => {
      const { clientId } = await fullClient();
      const before = await everythingStored();
      for (const mark of MARKS) expect(before).toContain(mark);
      expect(await done(anonymizeClient(clientId, state.actor, op()))).toEqual({ clientId });
      const after = await everythingStored();
      for (const mark of MARKS) expect(after).not.toContain(mark);
    });

    it('never writes personal data to the audit in the first place', async () => {
      await fullClient();
      const entries = await db().select().from(businessAudit);
      expect(entries.length).toBeGreaterThan(10);
      for (const mark of MARKS) expect(JSON.stringify(entries).toLowerCase()).not.toContain(mark);
    });

    it('keeps the rows that statistics need and empties the rest', async () => {
      const { clientId } = await fullClient();
      const funnel = await leadSourceFunnel(range);
      expect(funnel[0]).toEqual({ source: 'instagram', masuk: 2, konsultasi: 2, proposal: 2, menang: 1 });
      await done(anonymizeClient(clientId, state.actor, op()));
      expect(await leadSourceFunnel(range)).toEqual(funnel);
      const detail = (await getClient(clientId))!;
      expect(detail.client).toMatchObject({
        name: 'Klien terhapus',
        stage: 'klien',
        billingAddress: null,
        notes: null,
        ownerId: null,
        anonymizedAt: expect.any(Date),
      });
      expect(detail.contacts).toEqual([]);
      expect(detail.leads).toHaveLength(2);
      for (const lead of detail.leads) {
        expect(lead).toMatchObject({ title: 'Prospek terhapus', source: 'instagram', nextActionOn: null, activities: [] });
      }
      expect(detail.accessRecords).toMatchObject([{ holderName: 'Terhapus', accountHint: null, vaultReference: null }]);
      expect(detail.renewals).toMatchObject([{ name: 'Perpanjangan terhapus', status: 'dihentikan', cost: 250_000 }]);
    });

    it('does not touch another client or its operations', async () => {
      const { clientId } = await fullClient();
      const operationId = op();
      const other = await done(createQuickLead(quickLead({ clientName: 'Toko Contoh' }), state.actor, operationId));
      const before = await getClient(other.clientId);
      await done(anonymizeClient(clientId, state.actor, op()));
      expect(await getClient(other.clientId)).toEqual(before);
      const [operation] = await db()
        .select()
        .from(businessOperations)
        .where(eq(businessOperations.operationId, operationId));
      expect(operation!.inputHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('forgets what was sent, so an old request can neither be guessed nor repeated', async () => {
      const operationId = op();
      const lead = await done(createQuickLead(quickLead(), state.actor, operationId));
      await done(anonymizeClient(lead.clientId, state.actor, op()));
      const rows = await db().select().from(businessOperations).where(eq(businessOperations.entityId, lead.id));
      expect(rows.map((row) => row.inputHash)).toEqual(['anonymized']);
      expect(await createQuickLead(quickLead(), state.actor, operationId)).toEqual(refused('operation_reused'));
      expect(await db().$count(clients)).toBe(1);
    });

    it('is hidden from the lists', async () => {
      const { clientId } = await fullClient();
      await done(anonymizeClient(clientId, state.actor, op()));
      for (const list of [listClients(), listLeads(), listRenewals()]) {
        expect(await list).toEqual({ items: [], limitReached: false });
      }
    });

    it('refuses every later change', async () => {
      const { clientId, lead, contact, access, renewal } = await fullClient();
      const { actor } = state;
      const renewalInput = { kind: 'domain', name: 'contoh.test', expiresOn: '2029-01-01', payer: 'klien' } as const;
      const { id: ownRenewal } = await done(saveRenewal({ ...renewalInput, clientId: null }, actor, op()));
      await done(anonymizeClient(clientId, actor, op()));
      const before = await everythingStored();
      const attempts: Promise<MutationResult<unknown>>[] = [
        createQuickLead(quickLead({ clientId }), actor, op()),
        saveClient({ ...clientInput(), id: clientId, expectedRevision: 5 }, actor, op()),
        saveContact({ clientId, name: 'Budi Contoh' }, actor, op()),
        saveContact({ clientId, id: contact.id, name: 'Budi Contoh', expectedRevision: 1 }, actor, op()),
        updateLead(lead.id, { title: 'Baru' }, 4, actor, op()),
        addLeadActivity(lead.id, { happenedOn: today, channel: 'email', summary: 'Baru' }, actor, op()),
        saveAccessRecord({ clientId, serviceName: 'Baru', holderName: 'Baru', grantedOn: '2026-01-10' }, actor, op()),
        revokeAccessRecord(access.id, '2026-02-01', actor, op()),
        saveRenewal({ ...renewalInput, clientId }, actor, op()),
        saveRenewal({ ...renewalInput, clientId: null, id: renewal.id, expectedRevision: 3 }, actor, op()),
        saveRenewal({ ...renewalInput, clientId, id: ownRenewal, expectedRevision: 1 }, actor, op()),
        extendRenewal(renewal.id, '2030-01-01', 3, actor, op()),
      ];
      for (const attempt of attempts) expect(await attempt).toEqual(refused('client_anonymized'));
      expect(await everythingStored()).toBe(before);
    });

    it('can be asked twice, and answers not_found for an unknown client', async () => {
      const { clientId } = await addLead();
      const operationId = op();
      await done(anonymizeClient(clientId, state.actor, operationId));
      const { client } = (await getClient(clientId))!;
      expect(await anonymizeClient(clientId, state.actor, operationId)).toEqual({ ok: true, value: { clientId }, replayed: true });
      expect(await anonymizeClient(clientId, state.other, op())).toEqual({ ok: true, value: { clientId }, replayed: false });
      expect((await getClient(clientId))!.client).toEqual(client);
      const entries = await db().select().from(businessAudit).where(eq(businessAudit.action, 'client.anonymize'));
      expect(entries).toHaveLength(1);
      expect(await anonymizeClient(crypto.randomUUID(), state.actor, op())).toEqual({ ok: false, reason: 'not_found' });
    });

    it('takes an id in capitals and gives back the stored one', async () => {
      const { clientId } = await addLead();
      const operationId = op();
      const anonymize = () => anonymizeClient(clientId.toUpperCase(), state.actor, operationId);
      expect(await anonymize()).toEqual({ ok: true, value: { clientId }, replayed: false });
      expect(await anonymize()).toEqual({ ok: true, value: { clientId }, replayed: true });
      const entries = await db().select().from(businessAudit).where(eq(businessAudit.action, 'client.anonymize'));
      expect(entries).toMatchObject([{ entityId: clientId }]);
    });

    it('wins or loses cleanly against a stage change at the same moment', async () => {
      const win = (id: string) => () => updateLead(id, { stage: 'menang' }, 1, state.actor, op());
      const anonymize = (clientId: string) => () => anonymizeClient(clientId, state.other, op());

      const one = await addLead({ need: 'Rahasia' });
      const [moved, cleared] = await overlap(one.clientId, win(one.id), anonymize(one.clientId));
      expect([moved.ok, cleared.ok]).toEqual([true, true]);
      expect(await getClient(one.clientId)).toMatchObject({
        client: { name: 'Klien terhapus', stage: 'klien' },
        leads: [{ title: 'Prospek terhapus', stage: 'menang' }],
      });

      const two = await addLead({ need: 'Rahasia' });
      const [clearedFirst, late] = await overlap(two.clientId, anonymize(two.clientId), win(two.id));
      expect(clearedFirst.ok).toBe(true);
      expect(late).toEqual(refused('client_anonymized'));
      expect(await getClient(two.clientId)).toMatchObject({
        client: { name: 'Klien terhapus', stage: 'prospek' },
        leads: [{ title: 'Prospek terhapus', stage: 'baru' }],
      });
    });

    it('also clears a contact and an activity that arrive just before it', async () => {
      const lead = await addLead();
      const summary = 'Rahasia';
      const results = await overlap(
        lead.clientId,
        () => saveContact({ clientId: lead.clientId, name: 'Rahasia' }, state.actor, op()),
        () => addLeadActivity(lead.id, { happenedOn: today, channel: 'email', summary }, state.actor, op()),
        () => anonymizeClient(lead.clientId, state.other, op()),
      );
      expect(results.map((result) => result.ok)).toEqual([true, true, true]);
      expect(await everythingStored()).not.toContain('rahasia');
      const hashes = await db().select().from(businessOperations).orderBy(asc(businessOperations.createdAt));
      expect(hashes.filter((row) => row.inputHash !== 'anonymized').map((row) => row.kind)).toEqual(['client.anonymize']);
      expect(await db().$count(clientContacts)).toBe(0);
      expect(await db().$count(clientAccessRecords)).toBe(0);
    });
  });
});
