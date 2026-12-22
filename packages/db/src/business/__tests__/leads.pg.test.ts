import crypto from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { todayJakarta, type LeadStage } from '@colonyhub/content/business';
import {
  addLeadActivity,
  businessAudit,
  clientContacts,
  clients,
  createQuickLead,
  getClient,
  getLead,
  getPostgresDb,
  leadActivities,
  leads,
  leadSourceFunnel,
  LIST_LIMIT,
  listLeads,
  listPeople,
  saveClient,
  updateLead,
} from '../../index';
import { clientInput, databaseUrl, done, op, quickLead, refused, useClientDatabase } from './client-fixtures';

const today = todayJakarta();

describe.skipIf(!databaseUrl)('leads', () => {
  const { state, addLead, addClient, addContact, overlap } = useClientDatabase();
  const db = () => getPostgresDb();
  const move = (id: string, stage: LeadStage, revision: number) =>
    done(updateLead(id, stage === 'kalah' ? { stage, lostReason: 'Anggaran' } : { stage }, revision, state.actor, op()));
  const clientOf = async (clientId: string) => (await getClient(clientId))!.client;

  describe('createQuickLead', () => {
    it('stores a client, its primary contact and the lead together', async () => {
      const lead = await addLead({ sourceDetail: 'Story' });
      expect(lead).toMatchObject({
        title: 'Website perusahaan',
        stage: 'baru',
        source: 'instagram',
        sourceDetail: 'Story',
        units: ['web-development'],
        receivedOn: today,
        nextActionOn: '2027-01-08',
        revision: 1,
      });
      expect(await getClient(lead.clientId)).toMatchObject({
        client: {
          name: 'PT Contoh Satu',
          kind: 'perusahaan',
          stage: 'prospek',
          firstSource: 'instagram',
          firstSourceDetail: 'Story',
          lastActivityOn: today,
        },
        contacts: [{ name: 'PT Contoh Satu', whatsappDigits: '6281234567890', email: null, isPrimary: true }],
        leads: [{ id: lead.id }],
      });
    });

    it('stores an email address as email', async () => {
      const lead = await addLead({ contact: 'Halo@Contoh.test' });
      expect((await getClient(lead.clientId))!.contacts).toMatchObject([
        { email: 'halo@contoh.test', whatsappDigits: null },
      ]);
    });

    it('adds only a lead to an existing client, and counts that as activity', async () => {
      const client = await addClient({ stage: 'arsip' });
      await db().update(clients).set({ lastActivityOn: '2026-01-05' }).where(eq(clients.id, client.id));
      await addLead({ clientId: client.id, clientName: 'Nama Lain', contact: '0813-0000-0000' });
      expect(await getClient(client.id)).toMatchObject({
        client: { name: 'PT Contoh Satu', stage: 'arsip', lastActivityOn: today },
        contacts: [],
        leads: [{ title: 'Website perusahaan' }],
      });
      expect(await db().$count(clients)).toBe(1);
    });

    it('stores nothing when a part of it is refused', async () => {
      expect(await createQuickLead(quickLead({ contact: 'bukan kontak' }), state.actor, op())).toEqual(
        refused('invalid_contact'),
      );
      const unknown = quickLead({ clientId: crypto.randomUUID() });
      expect(await createQuickLead(unknown, state.actor, op())).toEqual({ ok: false, reason: 'not_found' });
      const broken = quickLead({ nextActionOn: 'besok' });
      await expect(createQuickLead(broken, state.actor, op())).rejects.toThrow();
      for (const table of [clients, clientContacts, leads, businessAudit]) expect(await db().$count(table)).toBe(0);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('answers a retry after midnight with the same lead', async () => {
      const operationId = op();
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-07T16:59:00Z') });
      const lead = await done(createQuickLead(quickLead(), state.actor, operationId));
      expect(lead.receivedOn).toBe('2027-01-07');
      vi.setSystemTime(new Date('2027-01-07T17:01:00Z'));
      expect(await createQuickLead(quickLead(), state.actor, operationId)).toMatchObject({
        ok: true,
        replayed: true,
        value: { id: lead.id, receivedOn: '2027-01-07' },
      });
    });

    it('stores one lead when the same request arrives twice at once', async () => {
      const operationId = op();
      const results = await Promise.all(
        [1, 2].map(() => createQuickLead(quickLead(), state.actor, operationId)),
      );
      expect(results.map((result) => result.ok && result.replayed).sort()).toEqual([false, true]);
      expect([await db().$count(clients), await db().$count(leads)]).toEqual([1, 1]);
    });
  });

  describe('updateLead', () => {
    it('lets one of two people win and tells the other the current revision', async () => {
      const lead = await addLead();
      const [first, second] = await overlap(
        lead.clientId,
        () => updateLead(lead.id, { title: 'Pertama' }, 1, state.actor, op()),
        () => updateLead(lead.id, { title: 'Kedua', nextAction: 'Telepon' }, 1, state.other, op()),
      );
      expect(first).toMatchObject({ ok: true, value: { title: 'Pertama', revision: 2 } });
      expect(second).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
      expect((await getClient(lead.clientId))!.leads).toMatchObject([{ title: 'Pertama', nextAction: null, revision: 2 }]);
    });

    it('keeps what is left out, clears null and audits only field names', async () => {
      const lead = await addLead({ sourceDetail: 'Story' });
      const patch = { nextAction: 'Kirim contoh', nextActionOn: null, ownerId: state.other.userId, title: lead.title };
      expect(await done(updateLead(lead.id, patch, 1, state.actor, op()))).toMatchObject({
        nextAction: 'Kirim contoh',
        nextActionOn: null,
        sourceDetail: 'Story',
        units: ['web-development'],
      });
      const [entry] = await db().select().from(businessAudit).where(eq(businessAudit.action, 'lead.update'));
      expect(entry).toMatchObject({ entityId: lead.id, fields: ['nextAction', 'nextActionOn', 'ownerId'] });
    });

    it('makes the client a client when the lead is won, and a prospect again when it is reopened', async () => {
      const lead = await addLead();
      const won = await move(lead.id, 'menang', 1);
      expect(won.closedAt).toBeInstanceOf(Date);
      expect(await clientOf(lead.clientId)).toMatchObject({ stage: 'klien', revision: 2 });
      expect(await move(lead.id, 'dihubungi', 2)).toMatchObject({ closedAt: null });
      expect((await clientOf(lead.clientId)).stage).toBe('prospek');
    });

    it('keeps a client with another won lead', async () => {
      const lead = await addLead();
      const second = await addLead({ clientId: lead.clientId });
      await move(lead.id, 'menang', 1);
      await move(second.id, 'menang', 1);
      await move(lead.id, 'dihubungi', 2);
      expect((await clientOf(lead.clientId)).stage).toBe('klien');
      await move(second.id, 'dihubungi', 2);
      expect((await clientOf(lead.clientId)).stage).toBe('prospek');
    });

    it('never demotes someone who was entered as a client by hand', async () => {
      const cases: [string, () => Promise<{ id: string }>][] = [
        ['created as one', () => addClient({ stage: 'klien' })],
        ['made one later', async () => {
          const { id } = await addClient();
          return done(saveClient({ ...clientInput({ stage: 'klien' }), id, expectedRevision: 1 }, state.actor, op()));
        }],
        ['archived afterwards', async () => {
          const { id } = await addClient({ stage: 'klien' });
          return done(saveClient({ ...clientInput({ stage: 'arsip' }), id, expectedRevision: 1 }, state.actor, op()));
        }],
      ];
      for (const [name, enter] of cases) {
        const { id: clientId } = await enter();
        const lead = await addLead({ clientId });
        await move(lead.id, 'menang', 1);
        await move(lead.id, 'dihubungi', 2);
        expect((await clientOf(clientId)).stage, name).toBe('klien');
      }
    });

    it('still demotes a client whose form was only saved again, or who was set back to prospect', async () => {
      const saveStage = async (id: string, stage: 'prospek' | 'klien') => {
        const { revision } = await clientOf(id);
        await done(saveClient({ ...clientInput({ stage }), id, expectedRevision: revision }, state.actor, op()));
      };
      const saved = await addLead();
      await move(saved.id, 'menang', 1);
      await saveStage(saved.clientId, 'klien');
      await move(saved.id, 'dihubungi', 2);
      expect((await clientOf(saved.clientId)).stage).toBe('prospek');

      const { id: clientId } = await addClient({ stage: 'klien' });
      await saveStage(clientId, 'prospek');
      const lead = await addLead({ clientId });
      await move(lead.id, 'menang', 1);
      await move(lead.id, 'dihubungi', 2);
      expect((await clientOf(clientId)).stage).toBe('prospek');
    });

    it('refuses a received date in the future', async () => {
      const lead = await addLead();
      const receive = (receivedOn: string) => updateLead(lead.id, { receivedOn }, 1, state.actor, op());
      expect(await receive('2099-01-01')).toEqual(refused('date_in_future'));
      expect(await done(receive('2026-01-05'))).toMatchObject({ receivedOn: '2026-01-05' });
    });

    it('takes ids in capitals and audits them as they are stored', async () => {
      const lead = await addLead();
      const ownerId = state.other.userId!;
      await done(updateLead(lead.id, { ownerId }, 1, state.actor, op()));
      await state.sql`UPDATE users SET status = 'disabled' WHERE id = ${ownerId}`;
      const patch = { title: 'Baru', ownerId: ownerId.toUpperCase() };
      await done(updateLead(lead.id.toUpperCase(), patch, 2, state.actor, op()));
      const activity = { happenedOn: today, channel: 'email', summary: 'Isi' } as const;
      await done(addLeadActivity(lead.id.toUpperCase(), activity, state.actor, op()));
      const entries = await db().select().from(businessAudit).where(eq(businessAudit.entityId, lead.id));
      expect(entries.map(({ action, fields }) => [action, fields]).sort()).toEqual([
        ['lead.activity', []],
        ['lead.create', []],
        ['lead.update', ['ownerId']],
        ['lead.update', ['title']],
      ]);
    });

    it('does not let an old client form undo that the client was won', async () => {
      const lead = await addLead();
      await move(lead.id, 'menang', 1);
      const old = { ...clientInput({ stage: 'prospek' }), id: lead.clientId, expectedRevision: 1 };
      expect(await saveClient(old, state.actor, op())).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
    });

    it('needs a reason for a lost lead and removes it when the lead is reopened', async () => {
      const lead = await addLead();
      const update = (patch: Parameters<typeof updateLead>[1], revision: number) =>
        updateLead(lead.id, patch, revision, state.actor, op());
      expect(await update({ stage: 'kalah' }, 1)).toEqual(refused('lost_reason_required'));
      expect(await update({ lostReason: 'Anggaran' }, 1)).toEqual(refused('lost_reason_not_allowed'));
      const lost = await done(update({ stage: 'kalah', lostReason: 'Anggaran' }, 1));
      expect(lost).toMatchObject({ lostReason: 'Anggaran', closedAt: expect.any(Date) });
      // Correcting the reason does not close it a second time.
      const corrected = await done(update({ stage: 'kalah', lostReason: 'Jadwal' }, 2));
      expect(corrected).toMatchObject({ lostReason: 'Jadwal', closedAt: lost.closedAt });
      expect(await done(update({ stage: 'dihubungi' }, 3))).toMatchObject({ lostReason: null, closedAt: null });
    });

    it('opens a closed lead only to dihubungi', async () => {
      const lead = await addLead();
      await move(lead.id, 'menang', 1);
      expect(await updateLead(lead.id, { stage: 'proposal' }, 2, state.actor, op())).toEqual(refused('invalid_stage_move'));
      const lost = { stage: 'kalah', lostReason: 'Anggaran' } as const;
      expect(await updateLead(lead.id, lost, 2, state.actor, op())).toEqual(refused('invalid_stage_move'));
    });

    it('counts a stage change as activity, not another edit', async () => {
      const lead = await addLead();
      const quiet = () =>
        db().update(clients).set({ lastActivityOn: '2026-01-05' }).where(eq(clients.id, lead.clientId));
      await quiet();
      await done(updateLead(lead.id, { title: 'Baru' }, 1, state.actor, op()));
      expect((await clientOf(lead.clientId)).lastActivityOn).toBe('2026-01-05');
      await move(lead.id, 'konsultasi', 2);
      expect(await clientOf(lead.clientId)).toMatchObject({ lastActivityOn: today, revision: 1 });
    });

    it('refuses an unknown lead and an owner who cannot work on it', async () => {
      const lead = await addLead();
      const update = (id: string, ownerId: string | null) => updateLead(id, { ownerId }, 1, state.actor, op());
      expect(await update(crypto.randomUUID(), null)).toEqual({ ok: false, reason: 'not_found' });
      expect(await update('bukan-uuid', null)).toEqual({ ok: false, reason: 'not_found' });
      expect(await update(lead.id, state.disabledId)).toEqual(refused('owner_not_found'));
      await done(update(lead.id, state.other.userId));
      const cleared = await done(updateLead(lead.id, { ownerId: null }, 2, state.actor, op()));
      expect(cleared.ownerId).toBeNull();
    });

    it('answers a retry without saving again, and refuses the operation id for another lead', async () => {
      const lead = await addLead();
      const operationId = op();
      const save = (id: string) => updateLead(id, { stage: 'dihubungi' }, 1, state.actor, operationId);
      await done(save(lead.id));
      expect(await save(lead.id)).toMatchObject({ ok: true, replayed: true, value: { revision: 2 } });
      const other = await addLead();
      expect(await save(other.id)).toEqual(refused('operation_reused'));
    });
  });

  describe('addLeadActivity', () => {
    const add = (leadId: string, happenedOn: string) =>
      addLeadActivity(leadId, { happenedOn, channel: 'whatsapp', summary: 'Kirim contoh' }, state.actor, op());

    it('stores who wrote it and moves the last activity forward only', async () => {
      const lead = await addLead();
      await db().update(clients).set({ lastActivityOn: '2026-01-05' }).where(eq(clients.id, lead.clientId));
      expect(await done(add(lead.id, '2026-03-01'))).toMatchObject({ createdBy: state.actor.userId, summary: 'Kirim contoh' });
      expect((await clientOf(lead.clientId)).lastActivityOn).toBe('2026-03-01');
      await done(add(lead.id, '2026-02-01'));
      const { client, leads: found } = (await getClient(lead.clientId))!;
      expect(client.lastActivityOn).toBe('2026-03-01');
      expect(found[0]!.activities.map((activity) => activity.happenedOn)).toEqual(['2026-03-01', '2026-02-01']);
      expect(found[0]!.revision).toBe(1);
    });

    it('refuses a date in the future and an unknown lead', async () => {
      const lead = await addLead();
      expect(await add(lead.id, '2099-01-01')).toEqual(refused('date_in_future'));
      expect(await add(crypto.randomUUID(), today)).toEqual({ ok: false, reason: 'not_found' });
      expect(await db().$count(leadActivities)).toBe(0);
    });
  });

  describe('listLeads', () => {
    const titles = async (filter?: Parameters<typeof listLeads>[0]) =>
      (await listLeads(filter)).items.map((lead) => lead.title);

    it('puts the nearest follow-up first and closed leads last', async () => {
      const won = await addLead({ need: 'Menang', nextActionOn: '2027-01-01' });
      await move(won.id, 'menang', 1);
      await addLead({ need: 'Nanti', nextActionOn: '2027-02-01' });
      await addLead({ need: 'Dekat', nextActionOn: '2027-01-05' });
      const undated = await addLead({ need: 'Tanpa tanggal' });
      await done(updateLead(undated.id, { nextActionOn: null }, 1, state.actor, op()));
      expect(await titles()).toEqual(['Dekat', 'Nanti', 'Tanpa tanggal', 'Menang']);
      expect((await listLeads()).items[0]).toMatchObject({ clientName: 'PT Contoh Satu', units: ['web-development'] });
    });

    it('filters by stage, source, unit, owner and text', async () => {
      const one = await addLead({ need: 'Satu', source: 'artikel', units: ['growth', 'social'] });
      await done(updateLead(one.id, { stage: 'konsultasi', ownerId: state.other.userId }, 1, state.actor, op()));
      await addContact(one.clientId, { name: 'Sari Contoh', whatsappDigits: '6285550001111', email: 'sari@contoh.test' });
      await addLead({ need: 'Dua', clientName: 'Toko Contoh', units: [] });
      for (const filter of [
        { stage: 'konsultasi' },
        { source: 'artikel' },
        { unit: 'social' },
        { ownerId: state.other.userId! },
        { q: 'SARI' },
        { q: '0855 5000' },
        { q: 'contoh satu', stage: 'konsultasi' },
        { q: 'sari@contoh' },
        { q: 'sATu', source: 'artikel' },
      ] as const) {
        expect(await titles(filter)).toEqual(['Satu']);
      }
      expect(await titles({ q: 'sari', source: 'iklan' })).toEqual([]);
      expect(await titles({ q: '%' })).toEqual([]);
    });

    it('searches the title of a lead', async () => {
      await addLead({ need: 'Katalog 50% baru' });
      await addLead({ need: 'Katalog 500 baru' });
      expect(await titles({ q: 'katalog 50%' })).toEqual(['Katalog 50% baru']);
    });

    it('gives nothing for an owner id that is not one', async () => {
      await addLead();
      expect(await listLeads({ ownerId: 'bukan-uuid' })).toEqual({ items: [], limitReached: false });
    });

    it('says when there are more leads than it gives', async () => {
      const { clientId } = await addLead();
      await state.sql`
        INSERT INTO leads (client_id, title, source, received_on)
        SELECT ${clientId}, 'Contoh', 'lainnya', '2027-01-08' FROM generate_series(1, ${LIST_LIMIT}::int)`;
      const { items, limitReached } = await listLeads();
      expect([items.length, limitReached]).toEqual([LIST_LIMIT, true]);
    });
  });

  describe('leadSourceFunnel', () => {
    it('counts by the date a lead came in, and a won lead in every step', async () => {
      const add = async (source: 'artikel' | 'iklan', receivedOn: string, stage?: LeadStage) => {
        const lead = await addLead({ source });
        await done(updateLead(lead.id, { receivedOn }, 1, state.actor, op()));
        if (stage) await move(lead.id, stage, 2);
        return lead;
      };
      await add('artikel', '2025-10-01', 'menang');
      await add('artikel', '2025-12-31', 'konsultasi');
      await add('artikel', '2025-11-15', 'proposal');
      await add('artikel', '2025-11-15', 'dihubungi');
      await add('artikel', '2025-09-30', 'menang');
      await add('artikel', '2026-01-01', 'menang');
      const lost = await add('iklan', '2025-11-15', 'proposal');
      await move(lost.id, 'kalah', 3);

      const none = { masuk: 0, konsultasi: 0, proposal: 0, menang: 0 };
      expect(await leadSourceFunnel({ from: '2025-10', to: '2025-12' })).toEqual([
        { source: 'instagram', ...none },
        { source: 'artikel', masuk: 4, konsultasi: 3, proposal: 2, menang: 1 },
        { source: 'iklan', masuk: 1, konsultasi: 1, proposal: 1, menang: 0 },
        { source: 'referensi', ...none },
        { source: 'pencarian', ...none },
        { source: 'lainnya', ...none },
      ]);
    });

    it.each<[string, LeadStage[], object]>([
      ['lost at once', ['kalah'], { konsultasi: 0, proposal: 0, menang: 0 }],
      ['lost after a consultation', ['konsultasi', 'kalah'], { konsultasi: 1, proposal: 0, menang: 0 }],
      ['moved back', ['proposal', 'dihubungi'], { konsultasi: 1, proposal: 1, menang: 0 }],
      ['won at once', ['menang'], { konsultasi: 1, proposal: 1, menang: 1 }],
      ['won by mistake, then lost', ['menang', 'dihubungi', 'kalah'], { konsultasi: 0, proposal: 0, menang: 0 }],
      ['won, reopened and won again', ['konsultasi', 'menang', 'dihubungi', 'menang'], { konsultasi: 1, proposal: 1, menang: 1 }],
      ['won after a proposal, then reopened', ['proposal', 'menang', 'dihubungi'], { konsultasi: 1, proposal: 1, menang: 0 }],
    ])('counts the furthest stage of a lead that was %s', async (_name, stages, expected) => {
      const lead = await addLead();
      for (const [index, stage] of stages.entries()) await move(lead.id, stage, index + 1);
      const period = today.slice(0, 7);
      const [instagram] = await leadSourceFunnel({ from: period, to: period });
      expect(instagram).toEqual({ source: 'instagram', masuk: 1, ...expected });
    });

    it('remembers the furthest open stage on the lead', async () => {
      const lead = await addLead();
      expect(lead.reachedStage).toBe('baru');
      expect((await move(lead.id, 'proposal', 1)).reachedStage).toBe('proposal');
      expect((await move(lead.id, 'konsultasi', 2)).reachedStage).toBe('proposal');
      expect((await move(lead.id, 'kalah', 3)).reachedStage).toBe('proposal');
    });

    it('gives nothing for months that are not months', async () => {
      for (const range of [
        { from: '2026-13', to: '2026-12' },
        { from: '2026-10', to: 'desember' },
        { from: '0000-01', to: '2026-12' },
      ]) {
        expect(await leadSourceFunnel(range)).toEqual([]);
      }
    });
  });

  it('audits every write with the id of its record', async () => {
    const lead = await addLead();
    await move(lead.id, 'menang', 1);
    const entries = await db().select().from(businessAudit).orderBy(asc(businessAudit.createdAt));
    const seen = entries.map(({ action, entityId }) => `${action} ${entityId === lead.id || entityId === lead.clientId}`);
    expect(seen.sort()).toEqual([
      'client.create true',
      'client.update true',
      'contact.create false',
      'lead.create true',
      'lead.update true',
    ]);
  });

  describe('getLead', () => {
    it('gives one lead with its client, the primary contact and its own activities, the newest first', async () => {
      const lead = await addLead();
      await addContact(lead.clientId, { name: 'Sari Contoh', email: 'sari@contoh.test' });
      const other = await addLead({ clientId: lead.clientId, need: 'Lain' });
      const record = (leadId: string, happenedOn: string, summary: string) =>
        done(addLeadActivity(leadId, { happenedOn, channel: 'telepon', summary }, state.actor, op()));
      await record(lead.id, '2026-11-01', 'Lama');
      await record(lead.id, '2026-11-05', 'Baru');
      await record(other.id, '2026-11-09', 'Bukan ini');

      const found = await getLead(lead.id);
      expect(found).toMatchObject({
        id: lead.id,
        title: lead.title,
        revision: lead.revision,
        clientName: 'PT Contoh Satu',
        contact: { name: 'PT Contoh Satu', email: null, whatsappDigits: '6281234567890' },
      });
      expect(found!.activities.map(({ summary }) => summary)).toEqual(['Baru', 'Lama']);
    });

    it('has no contact when the client has none, and is null for an unknown or malformed id', async () => {
      const client = await addClient();
      const lead = await addLead({ clientId: client.id });
      expect(await getLead(lead.id)).toMatchObject({ contact: null, activities: [] });
      expect(await getLead(crypto.randomUUID())).toBeNull();
      expect(await getLead('bukan-uuid')).toBeNull();
    });
  });

  it('listPeople names everyone who can own a record, and says who no longer can', async () => {
    expect(await listPeople()).toEqual([
      { id: state.other.userId, name: 'dua', active: true },
      { id: state.actor.userId, name: 'satu', active: true },
      { id: state.disabledId, name: 'tiga', active: false },
    ]);
  });
});
