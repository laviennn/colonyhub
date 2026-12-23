import { todayJakarta } from '@colonyhub/content/business';
import { contentItems, getPostgresDb, kolCampaigns, kolPlacements, kols, saveClient, type Actor, type MenuPermissionFlags } from '@colonyhub/db';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as contentItem from '@/app/api/business/content-items/[id]/route';
import * as cancel from '@/app/api/business/content-items/[id]/cancel/route';
import * as move from '@/app/api/business/content-items/[id]/move/route';
import * as contentAssignees from '@/app/api/business/content-items/assignees/route';
import * as contentClients from '@/app/api/business/content-items/clients/route';
import * as contentProjects from '@/app/api/business/content-items/projects/route';
import * as requestReview from '@/app/api/business/content-items/request-review/route';
import * as content from '@/app/api/business/content-items/route';
import * as campaign from '@/app/api/business/kol-campaigns/[id]/route';
import * as campaignClients from '@/app/api/business/kol-campaigns/clients/route';
import * as campaignProjects from '@/app/api/business/kol-campaigns/projects/route';
import * as campaigns from '@/app/api/business/kol-campaigns/route';
import * as pay from '@/app/api/business/kol-placements/[id]/pay/route';
import * as placement from '@/app/api/business/kol-placements/[id]/route';
import * as placements from '@/app/api/business/kol-placements/route';
import * as anonymize from '@/app/api/business/kols/[id]/anonymize/route';
import * as archive from '@/app/api/business/kols/[id]/archive/route';
import * as kol from '@/app/api/business/kols/[id]/route';
import * as duplicates from '@/app/api/business/kols/duplicates/route';
import * as directory from '@/app/api/business/kols/route';
import * as reissue from '@/app/api/business/review-links/[id]/reissue/route';
import { signInWith } from './accounts-fixture';
import { callRoute as call, type Reply } from './api-call';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const every = { view: true, create: true, edit: true, publish: true, delete: true };
const op = () => crypto.randomUUID();
const AMOUNT = 7_654_321;
const CONTACTS = { email: 'kreator@rahasia.test', whatsappDigits: '6281398765432' };
const kolInput = { name: 'Creators Contoh', platforms: [{ platform: 'instagram', handle: '@Contoh.ID' }], niches: ['kuliner'] };
const rates = [{ label: '1 Reels', amount: AMOUNT, validFrom: '2027-01-01' }];

describe.skipIf(!databaseUrl)('content and creator routes', () => {
  let admin: string;
  let clientId: string;

  beforeAll(() => {
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
    vi.stubEnv('DATABASE_URL', databaseUrl);
  });
  beforeEach(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    const signedIn = await signInWith('superadmin');
    admin = signedIn.token;
    session.token = admin;
    const actor: Actor = { userId: signedIn.user.id, label: signedIn.user.email, correlationId: 'tes' };
    const client = await saveClient({ name: 'PT Contoh Satu', kind: 'perusahaan', firstSource: 'instagram' }, actor, op());
    if (!client.ok) throw new Error(client.reason);
    clientId = client.value.id;
  });
  afterAll(() => vi.unstubAllEnvs());

  const as = async (grants: Record<string, Partial<MenuPermissionFlags>>) => {
    session.token = (await signInWith(grants)).token;
  };
  const make = async (route: { POST: Parameters<typeof call>[0] }, input: object) => {
    const reply = await call(route.POST, { body: { input } });
    expect(reply.status, reply.text).toBe(201);
    return reply.body.value;
  };
  const contentInput = () => ({ clientId, channel: 'instagram', format: 'reels', title: 'Proses produksi', status: 'dikerjakan', plannedOn: '2027-01-05' });
  const campaignInput = () => ({ clientId, name: 'Peluncuran', fund: 'bisnis' });
  /** A creator with a rate, in a campaign with a budget, whose agreed work is live. */
  const setUpCampaign = async () => {
    const creator = await make(directory, { ...kolInput, ...CONTACTS, rates });
    const made = await make(campaigns, { ...campaignInput(), budget: AMOUNT });
    const work = { campaignId: made.id, kolId: creator.id, deliverable: '1 Reels' };
    const row = await make(placements, { ...work, agreedFee: AMOUNT, status: 'tayang' });
    return { creator, made, work, row };
  };

  it('plans content, sends it to the client, and gives the token once', async () => {
    const item = await make(content, contentInput());
    const month = await call(content.GET, { query: `?period=2027-01&clientId=${clientId}` });
    expect(month.body.value).toMatchObject({ items: [{ id: item.id, clientName: 'PT Contoh Satu' }], limitReached: false });
    expect((await call(content.GET, { query: '?period=2027-13' })).status).toBe(400);
    const skip = (more: object) => call(move.POST, { params: { id: item.id }, body: { expectedRevision: 1, status: 'dijadwalkan', ...more } });
    expect(await skip({})).toMatchObject({ status: 422, body: { code: 'needs_confirm' } });
    const body = { operationId: op(), input: { clientId, itemIds: [item.id] } };
    const sent = await call(requestReview.POST, { body });
    expect(sent).toMatchObject({ status: 201, body: { value: { rawToken: expect.any(String) } } });
    expect((await call(requestReview.POST, { body })).body.value).toEqual({ linkId: sent.body.value.linkId, rawToken: null });
    await as({ 'content-calendar': { view: true, publish: true } });
    expect((await call(reissue.POST, { params: { id: sent.body.value.linkId }, body: {} })).status).toBe(200);
  });

  it('no answer tells an amount without finance:view, no amount can be sent, and saving keeps it', async () => {
    const { creator, made, work, row } = await setUpCampaign();
    await as({ kol: every, 'content-calendar': every, finance: { ...every, view: false } });
    const change = (id: string, patch: object, expectedRevision = 1) => ({ params: { id }, body: { expectedRevision, patch } });
    const replies: [Reply, number][] = [
      [await call(directory.GET), 200],
      [await call(kol.GET, { params: { id: creator.id } }), 200],
      [await call(kol.PATCH, change(creator.id, { ...kolInput, name: 'Nama Baru' })), 200],
      [await call(campaigns.GET), 200],
      [await call(campaign.GET, { params: { id: made.id } }), 200],
      [await call(campaign.PATCH, change(made.id, { ...campaignInput(), name: 'Campaigns Baru' })), 200],
      [await call(placement.PATCH, change(row.id, { ...work, deliverable: '2 Reels' })), 200],
      [await call(pay.POST, { params: { id: row.id }, body: { expectedRevision: 2, spentOn: todayJakarta(), proofFileId: null } }), 403],
      [await call(archive.POST, { params: { id: creator.id }, body: { expectedRevision: 2 } }), 200],
    ];
    for (const [{ status, text }, expected] of replies) {
      expect(status, text).toBe(expected);
      for (const secret of [`${AMOUNT}`, 'rates', 'agreedFee', 'budget', '"agreed"', '"paid"', 'remaining']) expect(text).not.toContain(secret);
    }
    const refusals = [
      await call(directory.POST, { body: { input: { ...kolInput, rates } } }),
      await call(kol.PATCH, change(creator.id, { ...kolInput, rates: [] }, 3)),
      await call(campaigns.POST, { body: { input: { ...campaignInput(), budget: 1 } } }),
      await call(campaign.PATCH, change(made.id, { ...campaignInput(), budget: null }, 2)),
      await call(placements.POST, { body: { input: { ...work, agreedFee: 1 } } }),
      await call(placement.PATCH, change(row.id, { ...work, agreedFee: null }, 2)),
    ];
    for (const reply of refusals) expect(reply).toMatchObject({ status: 403, body: { code: 'finance_required' } });
    const db = getPostgresDb();
    expect(await db.select().from(kols)).toMatchObject([{ name: 'Nama Baru', rates }]);
    expect(await db.select().from(kolCampaigns)).toMatchObject([{ name: 'Campaigns Baru', budget: AMOUNT }]);
    expect(await db.select().from(kolPlacements)).toMatchObject([{ deliverable: '2 Reels', agreedFee: AMOUNT, status: 'tayang' }]);
    session.token = admin;
    expect((await call(campaign.GET, { params: { id: made.id } })).body.value.summary).toMatchObject({ agreed: AMOUNT, budget: AMOUNT, remaining: 0 });
  });

  it('pays a fee with kol:edit, finance:create and finance:view only', async () => {
    const { row } = await setUpCampaign();
    const attempt = () => call(pay.POST, { params: { id: row.id }, body: { expectedRevision: 1, spentOn: todayJakarta(), proofFileId: null } });
    await as({ kol: every, finance: { ...every, create: false } });
    expect((await attempt()).status).toBe(403);
    await as({ kol: every, finance: { ...every, view: false } });
    expect((await attempt()).status).toBe(403);
    await as({ kol: { ...every, edit: false }, finance: every });
    expect((await attempt()).status).toBe(403);
    await as({ kol: every, finance: every });
    expect(await attempt()).toMatchObject({ status: 200, body: { value: { status: 'dibayar' } } });
  });

  it('gives contacts of a creator to kol:view only, and never in a list, a campaign or a search', async () => {
    const { creator, made } = await setUpCampaign();
    expect((await call(kol.GET, { params: { id: creator.id } })).body.value.kol).toMatchObject(CONTACTS);
    const accounts = [{ platform: 'instagram', handle: 'https://instagram.com/contoh.id/' }];
    const same = await call(duplicates.POST, { body: { operationId: undefined, accounts } });
    expect(same.body.value).toMatchObject([{ id: creator.id, handle: 'contoh.id' }]);
    const open = [same, await call(directory.GET), await call(campaign.GET, { params: { id: made.id } }), await call(campaigns.GET)];
    for (const { text } of open) for (const secret of Object.values(CONTACTS)) expect(text).not.toContain(secret);
    for (const search of Object.values(CONTACTS)) expect((await call(directory.GET, { search })).body.value.items).toEqual([]);
    // Saving gives the record back, so it needs the right to read it.
    await as({ kol: { ...every, view: false }, finance: every });
    const body = { expectedRevision: 1, patch: kolInput };
    expect((await call(kol.PATCH, { params: { id: creator.id }, body })).status).toBe(403);
    expect((await call(archive.POST, { params: { id: creator.id }, body: { expectedRevision: 1 } })).status).toBe(403);
  });

  it('asks for its own action on every route, and gives pickers names only', async () => {
    const item = await make(content, contentInput());
    const { creator, made, work, row } = await setUpCampaign();
    const at = (id: string) => ({ params: { id } });
    const revision = { expectedRevision: 1 };
    const query = `?clientId=${clientId}`;
    const calls: Record<string, Record<string, (() => Promise<Reply>)[]>> = {
      'content-calendar': {
        view: [
          () => call(content.GET),
          () => call(contentItem.GET, at(item.id)),
          () => call(contentClients.GET),
          () => call(contentProjects.GET, { query }),
          () => call(contentAssignees.GET),
        ],
        create: [() => call(content.POST, { body: { input: contentInput() } })],
        edit: [
          () => call(contentItem.PATCH, { ...at(item.id), body: { ...revision, patch: contentInput() } }),
          () => call(move.POST, { ...at(item.id), body: { ...revision, status: 'ide' } }),
        ],
        publish: [() => call(requestReview.POST, { body: { input: { clientId, itemIds: [item.id] } } })],
        delete: [() => call(cancel.POST, { ...at(item.id), body: revision })],
      },
      kol: {
        view: [
          () => call(directory.GET),
          () => call(kol.GET, at(creator.id)),
          () => call(duplicates.POST, { body: { operationId: undefined, accounts: [] } }),
          () => call(campaigns.GET),
          () => call(campaign.GET, at(made.id)),
          () => call(campaignClients.GET),
          () => call(campaignProjects.GET, { query }),
        ],
        create: [
          () => call(directory.POST, { body: { input: kolInput } }),
          () => call(campaigns.POST, { body: { input: campaignInput() } }),
          () => call(placements.POST, { body: { input: work } }),
        ],
        edit: [
          () => call(kol.PATCH, { ...at(creator.id), body: { ...revision, patch: kolInput } }),
          () => call(campaign.PATCH, { ...at(made.id), body: { ...revision, patch: campaignInput() } }),
          () => call(placement.PATCH, { ...at(row.id), body: { ...revision, patch: work } }),
        ],
        delete: [
          () => call(archive.POST, { ...at(creator.id), body: revision }),
          () => call(anonymize.POST, { ...at(creator.id), body: {} }),
        ],
      },
    };
    const stored = async () => {
      const db = getPostgresDb();
      return [await db.select().from(contentItems), await db.select().from(kols), await db.select().from(kolCampaigns), await db.select().from(kolPlacements)];
    };
    const before = await stored();
    for (const [menu, actions] of Object.entries(calls)) {
      for (const [action, routes] of Object.entries(actions)) {
        await as({ [menu]: { ...every, [action]: false }, finance: every, projects: every, clients: every, team: every });
        for (const route of routes) expect((await route()).status, `${menu}:${action}`).toBe(403);
      }
      await as({ [menu]: { view: true } });
      for (const route of actions.view!) expect((await route()).status, menu).toBe(200);
      const names = (await call(menu === 'kol' ? campaignClients.GET : contentClients.GET)).body.value.items;
      expect(names).toEqual([{ id: clientId, name: 'PT Contoh Satu' }]);
    }
    expect(await stored()).toEqual(before);
  });
});
