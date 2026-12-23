import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignInput, KolInput, PlacementInput, PlacementPayment } from '@colonyhub/content/business';
import {
  anonymizeClient,
  anonymizeKol,
  archiveKol,
  businessAudit,
  businessOperations,
  campaignSummary,
  expenses,
  findKolDuplicates,
  getCampaign,
  getFinanceSummary,
  getKol,
  getPostgresDb,
  kolCampaigns,
  kolPlacements,
  kols,
  listCampaigns,
  listKols,
  payPlacement,
  registerFile,
  replaceExpense,
  saveCampaign,
  saveExpense,
  saveKol,
  savePlacement,
  storedFiles,
  voidExpense,
  type KolRecord,
  type PlacementRecord,
} from '../../index';
import { databaseUrl, done, op, refused, useClientDatabase } from './client-fixtures';
import { setToday, useFinanceDatabase } from './finance-fixture-f1';

const TODAY = '2027-03-05';
const FEE = 2_500_000;
const CONTACTS = { email: 'kreator@rahasia.test', whatsappDigits: '6281398765432' };

describe.skipIf(!databaseUrl)('creators', () => {
  const { state, addClient, overlap, addF1 } = useFinanceDatabase(useClientDatabase());
  const db = () => getPostgresDb();
  beforeEach(() => setToday(TODAY));
  afterEach(() => {
    vi.useRealTimers();
  });

  const kolInput = (more: Partial<KolInput> = {}): KolInput => ({
    name: 'Kreator Contoh',
    platforms: [{ platform: 'instagram', handle: 'contoh.id', followers: 12_400, followersAsOf: '2027-01-05' }],
    niches: ['kuliner'],
    city: 'Bandung',
    ...CONTACTS,
    notes: 'Suka kopi',
    ...more,
  });
  const addKol = (more: Partial<KolInput> = {}) => done(saveKol(kolInput(more), state.actor, op()));
  const addCampaign = async (more: Partial<CampaignInput> = {}) =>
    done(
      saveCampaign(
        { clientId: more.clientId ?? (await addClient()).id, name: 'Peluncuran', fund: 'bisnis', ...more },
        state.actor,
        op(),
      ),
    );
  const place = (input: PlacementInput & { id?: string; expectedRevision?: number }) => savePlacement(input, state.actor, op());
  const addPlacement = async (more: Partial<PlacementInput> = {}) =>
    done(
      place({
        campaignId: more.campaignId ?? (await addCampaign()).id,
        kolId: more.kolId ?? (await addKol()).id,
        deliverable: '1 Reels',
        ...more,
      }),
    );
  const change = (row: PlacementRecord, more: Partial<PlacementInput>) =>
    place({ campaignId: row.campaignId, kolId: row.kolId, deliverable: row.deliverable, ...more, id: row.id, expectedRevision: row.revision });
  const pay = (row: PlacementRecord, more: Partial<PlacementPayment> = {}) =>
    payPlacement(row.id, { spentOn: '2027-02-20', proofFileId: null, ...more }, row.revision, state.actor, op());
  const allExpenses = () => db().select().from(expenses);

  describe('directory', () => {
    it('stores a creator, and keeps the rates and contacts that were not sent', async () => {
      const rates = [{ label: '1 Reels', amount: FEE, validFrom: '2027-01-01' }];
      const kol = await addKol({ rates });
      const { name, platforms, niches } = kolInput();
      const changed = await done(saveKol({ name: `${name} Baru`, platforms, niches, id: kol.id, expectedRevision: 1 }, state.actor, op()));
      expect(changed).toMatchObject({ name: 'Kreator Contoh Baru', rates, ...CONTACTS, city: 'Bandung', revision: 2 });
      expect(await saveKol({ ...kolInput(), id: kol.id, expectedRevision: 1 }, state.actor, op())).toEqual({
        ok: false,
        reason: 'conflict',
        currentRevision: 2,
      });
    });

    it('finds by name, account, niche and platform, and never by a contact', async () => {
      const first = await addKol();
      const second = await addKol({ name: 'Dapur Uji', niches: ['resep'], platforms: [{ platform: 'tiktok', handle: 'dapur_uji', followers: null, followersAsOf: null }] });
      const found = async (filter: Parameters<typeof listKols>[0]) => (await listKols(filter)).items.map(({ id }) => id);
      expect(await found({ q: '@contoh' })).toEqual([first.id]);
      expect(await found({ q: 'dapur' })).toEqual([second.id]);
      expect(await found({ q: 'resep' })).toEqual([second.id]);
      expect(await found({ q: 'tiktok' })).toEqual([second.id]);
      expect(await found({ platform: 'instagram' })).toEqual([first.id]);
      expect(await found({ niche: 'Kuliner' })).toEqual([first.id]);
      for (const q of ['rahasia', '6281398765432', '0813', 'kopi']) expect(await found({ q })).toEqual([]);
      const text = JSON.stringify(await listKols());
      for (const secret of [...Object.values(CONTACTS), 'Suka kopi', 'email', 'whatsapp', 'notes']) expect(text).not.toContain(secret);
      expect((await getKol(first.id))!.kol).toMatchObject(CONTACTS);
    });

    it('warns about an account that another creator has', async () => {
      const kol = await addKol();
      const same = [{ platform: 'instagram', handle: 'contoh.id' }] as const;
      expect(await findKolDuplicates(same)).toEqual([{ id: kol.id, name: 'Kreator Contoh', status: 'aktif', ...same[0] }]);
      expect(await findKolDuplicates(same, { exceptId: kol.id })).toEqual([]);
      expect(await findKolDuplicates([{ platform: 'tiktok', handle: 'contoh.id' }])).toEqual([]);
      // Only a warning.
      expect((await addKol()).id).not.toBe(kol.id);
    });

    it('archives on its own, and gives archived creators no new work', async () => {
      const kol = await addKol();
      expect(await saveKol({ ...kolInput(), status: 'arsip', id: kol.id, expectedRevision: 1 }, state.actor, op())).toEqual(refused('archive_separately'));
      const archived = await done(archiveKol(kol.id, 1, state.actor, op()));
      const { id: campaignId } = await addCampaign();
      const offer = { campaignId, kolId: kol.id, deliverable: '1 Reels' };
      expect(await place(offer)).toEqual(refused('kol_archived'));
      await done(saveKol({ ...kolInput(), status: 'aktif', id: kol.id, expectedRevision: archived.revision }, state.actor, op()));
      expect((await place(offer)).ok).toBe(true);
    });
  });

  describe('campaigns', () => {
    it('adds up what was agreed on, paid and is left, also below zero', async () => {
      const campaign = await addCampaign({ budget: 4_000_000 });
      const add = (more: Partial<PlacementInput>) => addPlacement({ campaignId: campaign.id, ...more });
      await add({ agreedFee: 9_000_000 });
      await add({ agreedFee: 9_000_000, status: 'batal' });
      await add({ agreedFee: FEE, status: 'disepakati' });
      const live = await add({ agreedFee: FEE, status: 'tayang' });
      await done(pay(live));
      const summary = { agreed: 5_000_000, paid: FEE, budget: 4_000_000, remaining: -1_000_000, placements: 3, live: 1 };
      expect(await campaignSummary(campaign.id)).toEqual(summary);
      const detail = (await getCampaign(campaign.id))!;
      expect(detail).toMatchObject({ clientName: 'PT Contoh Satu', summary });
      expect(detail.placements.items).toHaveLength(4);
      for (const secret of Object.values(CONTACTS)) expect(JSON.stringify(detail)).not.toContain(secret);
      const empty = await addCampaign();
      expect(await campaignSummary(empty.id)).toEqual({ agreed: 0, paid: 0, budget: null, remaining: null, placements: 0, live: 0 });
      expect((await listCampaigns({ clientId: campaign.clientId })).items.map(({ id }) => id)).toEqual([campaign.id]);
    });

    it('keeps its client, its budget when that was not sent, and its fund once a fee was paid', async () => {
      const campaign = await addCampaign({ budget: 4_000_000, brief: 'Uji rasa', startsOn: '2027-02-01' });
      const { clientId, name } = campaign;
      const save = (expectedRevision: number, more: Partial<CampaignInput>) =>
        saveCampaign({ clientId, name, fund: 'bisnis', ...more, id: campaign.id, expectedRevision }, state.actor, op());
      expect(await done(save(1, { name: 'Baru' }))).toMatchObject({ name: 'Baru', budget: 4_000_000, brief: 'Uji rasa' });
      expect(await save(2, { endsOn: '2027-01-01' })).toEqual(refused('ends_before_start'));
      expect(await save(2, { clientId: (await addClient({ name: 'PT Contoh Dua' })).id })).toEqual(refused('client_fixed'));
      const live = await addPlacement({ campaignId: campaign.id, agreedFee: FEE, status: 'tayang' });
      await done(pay(live));
      expect(await save(2, { fund: 'titipan' })).toEqual(refused('campaign_has_payments'));
      await done(save(2, { status: 'selesai' }));
      expect(await place({ campaignId: campaign.id, kolId: live.kolId, deliverable: '1 Story' })).toEqual(refused('campaign_closed'));
    });
  });

  describe('placements', () => {
    it('is an offer without a fee, and needs one to be agreed on', async () => {
      const offer = await addPlacement();
      expect(offer).toMatchObject({ status: 'ditawarkan', agreedFee: null });
      expect(await change(offer, { status: 'disepakati' })).toEqual(refused('fee_required'));
      const agreed = await done(change(offer, { status: 'disepakati', agreedFee: FEE }));
      expect(await change(agreed, { agreedFee: null })).toEqual(refused('fee_required'));
      expect(await change(agreed, { kolId: (await addKol()).id })).toEqual(refused('kol_fixed'));
      expect(await change(agreed, { status: 'dibayar' })).toEqual(refused('pay_separately'));
      const live = await done(change(agreed, { status: 'tayang', postUrl: 'https://contoh.test/p/1' }));
      expect(live).toMatchObject({ agreedFee: FEE, postUrl: 'https://contoh.test/p/1' });
      const cancelled = await done(change(live, { status: 'batal' }));
      expect(await change(cancelled, { status: 'tayang' })).toEqual(refused('placement_move_unavailable'));
    });

    it('pays the agreed fee from the fund, client and project of the campaign, once', async () => {
      const campaign = await addCampaign({ fund: 'titipan' });
      const live = await addPlacement({ campaignId: campaign.id, agreedFee: FEE, status: 'tayang' });
      const results = await overlap(campaign.clientId, () => pay(live), () => pay(live));
      expect(results).toEqual([
        expect.objectContaining({ ok: true, value: expect.objectContaining({ status: 'dibayar' }) }),
        { ok: false, reason: 'conflict', currentRevision: 2 },
      ]);
      const [expense, ...others] = await allExpenses();
      expect(others).toEqual([]);
      expect(expense).toMatchObject({
        spentOn: '2027-02-20', categoryKey: 'kol', description: 'Honor KOL', amount: FEE, fund: 'titipan', clientId: campaign.clientId, projectId: null, status: 'sah',
      });
      const [paid] = await db().select().from(kolPlacements);
      expect(paid!.expenseId).toBe(expense!.id);
      expect(await pay(paid!)).toEqual(refused('placement_paid'));
      expect(await change(paid!, { agreedFee: 1 })).toEqual(refused('placement_paid'));
      expect(await change(paid!, { status: 'batal' })).toEqual(refused('placement_paid'));
      const metric = { metric: 'Tayangan', value: '12.400', source: 'Insight Instagram', recordedOn: '2027-01-25' };
      expect(await done(change(paid!, { results: [metric] }))).toMatchObject({ status: 'dibayar', results: [metric] });
    });

    it('stores neither the expense nor the payment when one of them fails', async () => {
      const live = await addPlacement({ agreedFee: FEE, status: 'tayang' });
      expect(await pay(live, { spentOn: '2027-03-06' })).toEqual(refused('future_date'));
      // The expense is stored by then, and the placement cannot be.
      await state.sql`ALTER TABLE kol_placements ADD CONSTRAINT test_unpaid CHECK (status <> 'dibayar')`;
      await expect(pay(live)).rejects.toThrow();
      await state.sql`ALTER TABLE kol_placements DROP CONSTRAINT test_unpaid`;
      expect(await db().select().from(kolPlacements)).toEqual([live]);
      expect(await allExpenses()).toEqual([]);
      for (const row of [await addPlacement({ agreedFee: FEE, status: 'disepakati' }), await addPlacement()]) {
        expect(await pay(row)).toEqual(refused('placement_move_unavailable'));
      }
      expect(await pay(await addPlacement({ agreedFee: 0, status: 'tayang' }))).toEqual(refused('nothing_to_pay'));
    });

    it('keeps the proof with the expense, which Finance cannot replace or call something else', async () => {
      const live = await addPlacement({ agreedFee: FEE, status: 'tayang' });
      const file = await done(
        registerFile({ operationId: op(), store: 'private', originalName: 'bukti.pdf', contentType: 'application/pdf', byteSize: 1, sha256: 'x' }, state.actor),
      );
      const { expenseId } = await done(pay(live, { proofFileId: file.id }));
      const [stored] = await db().select().from(storedFiles);
      expect(stored).toMatchObject({ ownerType: 'expense', ownerId: expenseId });
      const other = await addPlacement({ agreedFee: FEE, status: 'tayang' });
      expect(await pay(other, { proofFileId: file.id })).toEqual(refused('proof_unavailable'));
      expect(await allExpenses()).toHaveLength(1);
      const values = { spentOn: '2027-02-20', categoryKey: 'kol', description: 'Honor KOL', amount: FEE, fund: 'bisnis' } as const;
      expect(await replaceExpense(expenseId!, { ...values, amount: 1, reason: 'Salah' }, 1, state.actor, op())).toEqual(refused('linked_to_kol'));
      expect(await saveExpense({ ...values, categoryKey: 'tools', id: expenseId!, expectedRevision: 1 }, state.actor, op())).toEqual(refused('linked_to_kol'));
      expect((await saveExpense({ ...values, vendor: 'Bank Contoh', id: expenseId!, expectedRevision: 1 }, state.actor, op())).ok).toBe(true);
    });

    it('goes back to live when its expense is cancelled, and can be paid again', async () => {
      const live = await addPlacement({ agreedFee: FEE, status: 'tayang' });
      const { expenseId } = await done(pay(live));
      await done(voidExpense(expenseId!, 'Salah tanggal', 1, state.actor, op()));
      const [back] = await db().select().from(kolPlacements);
      expect(back).toMatchObject({ status: 'tayang', expenseId: null, agreedFee: FEE });
      await done(pay(back!));
      expect((await allExpenses()).map(({ status }) => status).sort()).toEqual(['batal', 'sah']);
    });

    it('counts a fee as a cost of colonyhub, or against the money passed on for the client, and changes nothing else of F1', async () => {
      const { first, second } = await addF1();
      const before = await getFinanceSummary('2027-02', TODAY);
      const payFor = async (clientId: string, fund: CampaignInput['fund']) => {
        const campaign = await addCampaign({ clientId, fund });
        return done(pay(await addPlacement({ campaignId: campaign.id, agreedFee: 200_000, status: 'tayang' })));
      };
      await payFor(second.clientId, 'titipan');
      const passedOn = await getFinanceSummary('2027-02', TODAY);
      expect(passedOn).toEqual({ ...before, passthrough: { balance: 300_000, clients: [expect.objectContaining({ balance: 300_000 })] } });
      const { expenseId } = await payFor(first.clientId, 'bisnis');
      const own = await getFinanceSummary('2027-02', TODAY);
      expect(own).toMatchObject({ income: before.income, outstanding: before.outstanding, expense: { current: 700_000 }, net: { current: 11_600_000 } });
      await done(voidExpense(expenseId!, 'Batal', 1, state.actor, op()));
      expect(await getFinanceSummary('2027-02', TODAY)).toEqual(passedOn);
    });
  });

  describe('anonymizing', () => {
    it('removes who a creator is, and keeps niches, rates, results and fees', async () => {
      const rates = [{ label: '1 Reels', amount: FEE, validFrom: '2027-01-01' }];
      const kol = await addKol({ rates });
      const results = [{ metric: 'Tayangan', value: '9', source: 'Insight', recordedOn: '2027-01-25' }];
      const live = await addPlacement({ kolId: kol.id, agreedFee: FEE, status: 'tayang', postUrl: 'https://contoh.test/contoh.id/1', results });
      const anonymize = () => anonymizeKol(kol.id, state.actor, op());
      expect(await anonymize()).toEqual(refused('kol_has_active_work'));
      await done(pay(live));
      expect(await done(anonymize())).toEqual({ kolId: kol.id });
      expect((await anonymize()).ok).toBe(true);
      expect((await db().select().from(kols))[0]).toMatchObject({
        name: 'Kreator terhapus', platforms: [], city: null, email: null, whatsappDigits: null, notes: null,
        status: 'arsip', niches: ['kuliner'], rates,
      } satisfies Partial<KolRecord>);
      const [placement] = await db().select().from(kolPlacements);
      expect(placement).toMatchObject({ postUrl: null, agreedFee: FEE, status: 'dibayar', results });
      const operations = await db().select().from(businessOperations).where(eq(businessOperations.kind, 'kol.save'));
      expect(operations.map(({ inputHash }) => inputHash)).toEqual(['anonymized']);
      const text = JSON.stringify([await db().select().from(kols), await db().select().from(kolPlacements), await db().select().from(businessAudit)]);
      for (const secret of ['Kreator Contoh', 'contoh.id', '12400', 'Bandung', 'Suka kopi', ...Object.values(CONTACTS)]) expect(text).not.toContain(secret);
      expect((await listKols()).items).toEqual([]);
      expect(await saveKol({ ...kolInput(), id: kol.id, expectedRevision: 3 }, state.actor, op())).toEqual(refused('kol_anonymized'));
      expect(await change(placement!, { postUrl: 'https://contoh.test/lagi' })).toEqual(refused('kol_anonymized'));
      expect(await place({ campaignId: live.campaignId, kolId: kol.id, deliverable: 'x' })).toEqual(refused('kol_not_found'));
    });

    it('clears the campaigns of a client, once every creator was paid', async () => {
      const campaign = await addCampaign({ brief: 'Uji rasa' });
      const live = await addPlacement({ campaignId: campaign.id, agreedFee: FEE, status: 'tayang' });
      const anonymize = () => anonymizeClient(campaign.clientId, state.actor, op());
      expect(await anonymize()).toEqual(refused('has_active_work'));
      await done(pay(live));
      await done(anonymize());
      expect((await db().select().from(kolCampaigns))[0]).toMatchObject({ name: 'Kampanye terhapus', brief: '' });
      expect((await campaignSummary(campaign.id))!.paid).toBe(FEE);
      expect((await listCampaigns()).items).toEqual([]);
      const operations = await db().select().from(businessOperations).where(eq(businessOperations.kind, 'kol_campaign.save'));
      expect(operations.map(({ inputHash }) => inputHash)).toEqual(['anonymized']);
    });
  });
});
