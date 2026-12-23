import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  anonymizeClient,
  cancelProject,
  createOwnWork,
  createPortfolioFromProject,
  getPortfolio,
  getPostgresDb,
  getPublishedWork,
  getReviewByToken,
  listPublishedWork,
  projects,
  publicSyncJobs,
  removeExpiredFiles,
  requestPortfolioPermission,
  reviewLinks,
  storedFiles,
  submitReviewDecisions,
  withdrawPortfolio,
} from '../../index';
import { databaseUrl, done, op, refused } from './client-fixtures';
import { srcOf, useShowcaseDatabase } from './showcase-fixtures';

describe.skipIf(!databaseUrl)('portfolio', () => {
  const { state, addImage, text, input, save, workNow, addProject, addReady, ask, permit, publish, addPublished, overlap } =
    useShowcaseDatabase();
  const db = () => getPostgresDb();
  const fileIds = async () => (await db().select({ id: storedFiles.id }).from(storedFiles)).map(({ id }) => id);
  const sync = async (now = new Date()) => {
    const removed: string[] = [];
    await removeExpiredFiles(now, { remove: async (_store, pathname) => void removed.push(pathname) });
    return removed;
  };
  const inTwoDays = () => new Date(Date.now() + 48 * 60 * 60 * 1000);
  const withdraw = (id: string) => withdrawPortfolio(id, 'Diminta klien', state.actor, op());

  it('makes one page per project, with an address that does not name the client', async () => {
    const project = await addProject();
    const work = await done(createPortfolioFromProject(project.id, state.actor, op()));
    expect(work).toMatchObject({ clientProjectId: project.id, status: 'draft', clientName: 'PT Contoh Satu', revision: 1 });
    expect(work.slug).toMatch(/^work-[0-9a-f]{8}$/);
    expect(await createPortfolioFromProject(project.id, state.actor, op())).toEqual(refused('portfolio_exists'));
    expect(await publish(work.id)).toEqual(refused('locale_incomplete'));
  });

  it('is only published complete and with a permission for exactly this content', async () => {
    const { work, complete } = await addReady();
    expect(await publish(work.id)).toEqual(refused('permission_missing'));
    const rawToken = await ask(work.id);
    expect((await workNow(work.id)).status).toBe('review');
    expect(await publish(work.id)).toEqual(refused('permission_waiting'));
    const wrong = { itemRef: 'utama', decision: 'setuju' as const, note: null, payload: null };
    expect(await submitReviewDecisions({ rawToken, name: 'Budi Contoh', decisions: [wrong] })).toMatchObject({ reason: 'invalid' });
    await permit(rawToken);

    const en = text('A new site');
    for (const [body, code] of [
      [{ en: { ...en, approach: '' }, id: complete.body.id }, 'locale_incomplete'],
      [{ en: { ...en, outcomes: [{ text: 'Up', source: '' }] }, id: complete.body.id }, 'outcome_source_missing'],
    ] as const) {
      await done(save(await workNow(work.id), { ...complete, body: { en: { ...body.en, outcomes: [...body.en.outcomes] }, id: body.id } }));
      expect(await publish(work.id)).toEqual(refused(code));
    }
    // The same content as the client permitted, but typed again after a change.
    await done(save(await workNow(work.id), complete));
    expect(await publish(work.id)).toEqual(refused('permission_missing'));
    expect(await listPublishedWork('en')).toEqual([]);

    await permit(await ask(work.id));
    expect(await requestPortfolioPermission(work.id, (await workNow(work.id)).revision, state.actor, op())).toEqual(refused('permission_given'));
    expect(await done(publish(work.id))).toMatchObject({ status: 'published', permissionsApproved: true });
    expect(await publish(work.id)).toEqual(refused('already_published'));
  });

  it('can be published with a note about the permission, which does not outlive the content', async () => {
    const { work, complete } = await addReady();
    const noted = { ...complete, permissionNote: 'Email Budi Contoh, 8 Januari 2027' };
    await done(save(await workNow(work.id), noted));
    await done(publish(work.id));
    const changed = { ...noted, body: { en: text('Another title'), id: text('Judul lain') } };
    expect(await done(save(await workNow(work.id), changed))).toMatchObject({ permissionNote: null, status: 'published' });
    expect(await publish(work.id)).toEqual(refused('permission_missing'));
  });

  it('is not published with a note against what the client answers, or while the client can still answer', async () => {
    const { work, complete } = await addReady();
    const noted = { ...complete, permissionNote: 'OK lewat WhatsApp, 8 Januari 2027' };
    await done(save(await workNow(work.id), noted));
    const rawToken = await ask(work.id);
    expect(await publish(work.id)).toEqual(refused('permission_waiting'));
    const decline = { itemRef: 'utama', decision: 'tolak' as const, note: 'Belum', payload: null };
    await submitReviewDecisions({ rawToken, name: 'Budi Contoh', decisions: [decline] });
    expect(await publish(work.id)).toEqual(refused('permission_missing'));
    expect(await listPublishedWork('id')).toEqual([]);
  });

  it('forgets the name of a client that wants to stay unnamed, so a later version cannot show it', async () => {
    const { work } = await addPublished({ showClientName: false });
    expect(work).toMatchObject({ clientName: null, bodyJson: { draft: { clientName: null } } });
  });

  it('keeps the permitted version on the site until a new one is permitted', async () => {
    const { work, complete, rawToken } = await addPublished();
    const image = await addImage();
    const changed = { ...complete, heroImage: image, body: { en: text('Second'), id: text('Kedua') } };
    await done(save(work, changed));
    expect((await getReviewByToken(rawToken))!.state).toBe('dicabut');
    const [shown] = await listPublishedWork('id');
    expect(shown).toMatchObject({ title: 'Situs baru', heroImage: { src: srcOf(complete.heroImage!.fileId!) } });
    // Used by the site, and by the draft.
    expect(await sync(inTwoDays())).toEqual([]);

    const decline = { itemRef: 'utama', decision: 'tolak' as const, note: 'Belum', payload: null };
    await submitReviewDecisions({ rawToken: await ask(work.id), name: 'Budi Contoh', decisions: [decline] });
    expect(await workNow(work.id)).toMatchObject({ status: 'published', permissionLinkId: null });
    await permit(await ask(work.id));
    await done(publish(work.id));
    expect((await getPublishedWork('en', work.slug))!.title).toBe('Second');
    expect(await sync()).toHaveLength(1);
    expect(await fileIds()).toEqual([image.fileId]);
    expect(await save(await workNow(work.id), { ...changed, slug: 'alamat-lain' })).toEqual(refused('slug_locked'));
  });

  it('never gives away who the client is when the client wants to stay unnamed, nor anything internal', async () => {
    const { work, complete } = await addPublished({ showClientName: false });
    const [item] = await listPublishedWork('en');
    const detail = await getPublishedWork('en', work.slug);
    expect([item!.clientName, detail!.clientName]).toEqual([null, null]);
    const all = JSON.stringify([item, detail]);
    for (const secret of ['Contoh Satu', work.clientProjectId!, 'permission', 'fileId', 'amount', work.permissionLinkId!]) {
      expect(all).not.toContain(secret);
    }
    const named = { ...complete, body: { en: text('A site for Contoh Satu'), id: complete.body.id } };
    await done(save(await workNow(work.id), named));
    await permit(await ask(work.id), false);
    expect(await publish(work.id)).toEqual(refused('client_name_shown'));
  });

  it('is gone at once when it is withdrawn, with its images and its link', async () => {
    const { work, complete, rawToken } = await addPublished();
    const extra = await addImage();
    await done(save(work, { ...complete, gallery: [extra] }));
    await done(withdraw(work.id));
    expect([await listPublishedWork('en'), await getPublishedWork('id', work.slug)]).toEqual([[], null]);
    expect((await getReviewByToken(rawToken))!.state).toBe('dicabut');
    expect(await sync()).toHaveLength(1);
    expect(await fileIds()).toEqual([extra.fileId]);
    const detail = (await getPortfolio(work.id))!;
    expect(detail).toMatchObject({
      status: 'archived',
      published: null,
      permission: null,
      withdrawReason: 'Diminta klien',
      draft: { heroImage: { fileId: null, src: '' }, gallery: [{ fileId: extra.fileId }] },
    });
    expect(await withdraw(work.id)).toEqual(refused('not_published'));
    expect(await publish(work.id)).toEqual(refused('image_missing'));
    expect((await db().select().from(publicSyncJobs)).map(({ reason }) => reason)).toEqual(['portofolio', 'portofolio']);
  });

  it('needs no client for own work, but does need a note', async () => {
    const own = await done(createOwnWork({ kind: 'concept', title: 'Peta koloni' }, state.actor, op()));
    expect(own).toMatchObject({ slug: 'peta-koloni', clientProjectId: null });
    const second = await done(createOwnWork({ kind: 'internal', title: 'Peta koloni' }, state.actor, op()));
    expect(second.slug).toMatch(/^peta-koloni-[0-9a-f]{8}$/);
    expect(await save(second, input(second, { slug: 'peta-koloni' }))).toEqual(refused('slug_taken'));
    const complete = input(own, { clientName: 'PT Contoh Satu', heroImage: await addImage() });
    await done(save(own, complete));
    expect(await requestPortfolioPermission(own.id, 2, state.actor, op())).toEqual(refused('portfolio_not_client'));
    expect(await publish(own.id)).toEqual(refused('permission_missing'));
    await done(save(await workNow(own.id), { ...complete, permissionNote: 'Milik colonyhub' }));
    await done(publish(own.id));
    expect(await listPublishedWork('id')).toMatchObject([{ kind: 'concept', clientName: null }]);
  });

  it('takes images only from the person who uploaded them, once', async () => {
    const { work, complete } = await addReady();
    const other = await done(createOwnWork({ kind: 'internal', title: 'Lain' }, state.actor, op()));
    const stolen = input(other, { heroImage: complete.heroImage });
    expect(await save(other, stolen)).toEqual(refused('image_unavailable'));
    expect((await workNow(work.id)).bodyJson).toMatchObject({ draft: { heroImage: { src: srcOf(complete.heroImage!.fileId!) } } });
  });

  it('lets a change and an answer that arrive together end with a permission for the right content', async () => {
    const { project, work, complete } = await addReady();
    const rawToken = await ask(work.id);
    const now = await workNow(work.id);
    const changed = { ...complete, body: { en: text('Second'), id: text('Kedua') } };
    const [saved, late] = await overlap(project.clientId, () => save(now, changed), () => permit(rawToken));
    expect([saved.ok, late]).toEqual([true, { ok: false, reason: 'closed' }]);
    expect(await workNow(work.id)).toMatchObject({ permissionLinkId: null, status: 'draft' });
  });

  it('leaves nothing of a client that is anonymized', async () => {
    const { project, work } = await addPublished();
    const others = await addPublished();
    await done(cancelProject(project.id, { reason: 'x', confirmOpenItems: { deliverables: 0, milestones: 0 } }, project.revision, state.actor, op()));
    await done(anonymizeClient(project.clientId, state.actor, op()));
    expect((await listPublishedWork('en')).map(({ slug }) => slug)).toEqual([others.work.slug]);
    const [row] = await db().select().from(projects).where(eq(projects.id, work.id));
    expect(JSON.stringify(row)).not.toMatch(/Contoh|Situs|gambar\.test/);
    expect(row).toMatchObject({ status: 'archived', title: 'Deleted portfolio item', permissionLinkId: null, permissionNote: null });
    const links = await db().select().from(reviewLinks).where(eq(reviewLinks.targetId, work.id));
    expect(links).toMatchObject([{ snapshotJson: {}, revokedAt: expect.any(Date) }]);
    expect(await sync()).toHaveLength(1);
    expect((await db().select().from(publicSyncJobs)).map(({ reason }) => reason)).toContain('anonimkan');
  });
});
