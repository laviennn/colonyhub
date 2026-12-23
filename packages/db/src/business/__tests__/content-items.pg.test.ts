import crypto from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { ContentItemInput, ContentMove, ReviewDecision } from '@colonyhub/content/business';
import {
  anonymizeClient,
  answerableContentIds,
  businessAudit,
  cancelContentItem,
  contentItems,
  createProject,
  getContentItem,
  getPostgresDb,
  getReviewByToken,
  listContentItems,
  listProjectNames,
  moveContentItem,
  reissueReviewLink,
  requestContentReview,
  reviewDecisions,
  reviewLinks,
  revokeReviewLink,
  saveContentItem,
  saveTeamMember,
  submitReviewDecisions,
  type ContentItemRecord,
} from '../../index';
import { databaseUrl, done, op, refused, useClientDatabase } from './client-fixtures';

describe.skipIf(!databaseUrl)('content calendar', () => {
  const { state, addClient, overlap } = useClientDatabase();
  const db = () => getPostgresDb();

  const input = (clientId: string, more: Partial<ContentItemInput> = {}): ContentItemInput => ({
    clientId,
    channel: 'instagram',
    format: 'reels',
    title: 'Proses produksi',
    ...more,
  });
  const add = (clientId: string, more: Partial<ContentItemInput> = {}) =>
    done(saveContentItem(input(clientId, { status: 'dikerjakan', plannedOn: '2027-01-05', ...more }), state.actor, op()));
  const change = (item: ContentItemRecord, more: Partial<ContentItemInput>, expectedRevision = item.revision) =>
    saveContentItem({ ...input(item.clientId, { title: item.title }), ...more, id: item.id, expectedRevision }, state.actor, op());
  const move = (item: { id: string; revision: number }, to: ContentMove) => moveContentItem(item.id, to, item.revision, state.actor, op());
  const now = async (id: string) => (await getContentItem(id))!;
  const auditOf = (id: string) =>
    db().select({ action: businessAudit.action }).from(businessAudit).where(eq(businessAudit.entityId, id)).orderBy(asc(businessAudit.createdAt));

  const send = async (clientId: string, items: { id: string }[]) => {
    const { linkId, rawToken } = await done(
      requestContentReview({ clientId, itemIds: items.map(({ id }) => id) }, state.actor, op()),
    );
    return { linkId, rawToken: rawToken! };
  };
  const answer = (rawToken: string, answers: [{ id: string }, ReviewDecision][]) =>
    submitReviewDecisions({
      rawToken,
      name: 'Budi Contoh',
      decisions: answers.map(([{ id }, decision]) => ({
        itemRef: id,
        decision,
        note: decision === 'setuju' ? null : 'Ganti musiknya',
        payload: null,
      })),
    });
  const statuses = (result: Awaited<ReturnType<typeof answer>>) => (result.ok ? result.results.map(({ status }) => status) : result.reason);

  describe('planning', () => {
    it('stores content of a client, and keeps what was not sent', async () => {
      const client = await addClient();
      const project = await done(
        createProject({ clientId: client.id, name: 'Media sosial', model: 'grow', units: ['social'], startOn: '2027-01-04' }, state.actor, op()),
      );
      const member = await done(saveTeamMember({ name: 'Rina Contoh', kind: 'tim', units: ['social'] }, state.actor, op()));
      const item = await add(client.id, { projectId: project.id, assigneeId: member.id, caption: 'Halo', plannedTime: '09:30' });
      expect(item).toMatchObject({ status: 'dikerjakan', clientName: 'PT Contoh Satu', projectName: 'Media sosial', assigneeName: 'Rina Contoh', reviewRevision: 1 });
      const changed = await done(change(item, { title: 'Judul baru' }));
      expect(changed).toMatchObject({ caption: 'Halo', plannedTime: '09:30', assigneeId: member.id, revision: 2, reviewRevision: 2 });
      expect(await change(item, { title: 'Terlambat' })).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
      expect(await listProjectNames(client.id)).toEqual({ items: [{ id: project.id, name: 'Media sosial' }], limitReached: false });

      const other = await addClient({ name: 'PT Contoh Dua' });
      expect(await saveContentItem(input(other.id, { projectId: project.id }), state.actor, op())).toEqual(refused('project_not_found'));
      expect(await change(changed, { clientId: other.id })).toEqual(refused('client_fixed'));
      expect(await saveContentItem(input(other.id, { assigneeId: op() }), state.actor, op())).toEqual(refused('member_not_found'));
    });

    it('lists a month, with what has no date only when asked, and hides cancelled content', async () => {
      const client = await addClient();
      const other = await addClient({ name: 'PT Contoh Dua' });
      await add(client.id, { title: 'Siang', plannedTime: '13:00' });
      await add(client.id, { title: 'Pagi', plannedTime: '09:00' });
      await add(client.id, { title: 'Bulan depan', plannedOn: '2027-02-01' });
      await add(client.id, { title: 'Tanpa tanggal', plannedOn: null });
      await add(other.id, { title: 'Klien lain' });
      const cancelled = await add(client.id, { title: 'Batal' });
      await done(cancelContentItem(cancelled.id, 1, state.actor, op()));
      const titles = async (filter: Partial<Parameters<typeof listContentItems>[0]>) =>
        (await listContentItems({ period: '2027-01', clientId: client.id, ...filter })).items.map(({ title }) => title);
      expect(await titles({})).toEqual(['Pagi', 'Siang']);
      expect(await titles({ includeUnplanned: true })).toEqual(['Pagi', 'Siang', 'Tanpa tanggal']);
      expect(await titles({ status: 'batal' })).toEqual(['Batal']);
      expect(await titles({ clientId: undefined })).toEqual(['Pagi', 'Siang', 'Klien lain']);
      expect(await titles({ clientId: 'x' })).toEqual([]);
    });
  });

  describe('moving', () => {
    it('skips the client only with a confirmation, which the audit keeps', async () => {
      const item = await add((await addClient()).id);
      expect(await move(item, { status: 'dijadwalkan' })).toEqual(refused('needs_confirm'));
      expect((await now(item.id)).status).toBe('dikerjakan');
      const scheduled = await done(move(item, { status: 'dijadwalkan', confirmSkipApproval: true }));
      expect((await auditOf(item.id)).map(({ action }) => action)).toEqual(['content.create', 'content.skip_approval']);
      expect(await move(scheduled, { status: 'tayang' })).toEqual(refused('published_url_required'));
      expect(await change(scheduled, { plannedOn: null })).toEqual(refused('planned_date_required'));
      const live = await done(move(scheduled, { status: 'tayang', publishedUrl: 'https://contoh.test/1' }));
      expect(live).toMatchObject({ status: 'tayang', publishedUrl: 'https://contoh.test/1' });
      expect(await cancelContentItem(live.id, live.revision, state.actor, op())).toEqual(refused('content_move_unavailable'));
    });

    it('refuses the steps that have a way of their own', async () => {
      const { id: clientId } = await addClient();
      const item = await add(clientId, { plannedOn: null });
      expect(await move(item, { status: 'batal' })).toEqual(refused('cancel_separately'));
      expect(await move(item, { status: 'menunggu_klien' })).toEqual(refused('review_needs_request'));
      expect(await move(item, { status: 'tayang', publishedUrl: 'https://contoh.test/1' })).toEqual(refused('content_move_unavailable'));
      expect(await move(item, { status: 'dijadwalkan', confirmSkipApproval: true })).toEqual(refused('planned_date_required'));
      expect(await change(item, { status: 'disetujui' })).toEqual(refused('move_separately'));
      expect(await saveContentItem(input(clientId, { status: 'disetujui' }), state.actor, op())).toEqual(refused('move_separately'));
      const cancelled = await done(cancelContentItem(item.id, 1, state.actor, op()));
      expect(await change(cancelled, { title: 'Lagi' })).toEqual(refused('content_cancelled'));
    });
  });

  describe('client approval', () => {
    it('puts 1 to 40 items of one client in one link, and takes 40 answers at once', async () => {
      const client = await addClient();
      const items: ContentItemRecord[] = [];
      for (let n = 0; n < 40; n += 1) items.push(await add(client.id, { title: `Konten ${n}` }));
      const { linkId, rawToken } = await send(client.id, items);
      const [link] = await db().select().from(reviewLinks).where(eq(reviewLinks.id, linkId));
      expect(link).toMatchObject({ kind: 'content', targetId: client.id, clientId: client.id });
      expect((await db().select().from(contentItems)).every(({ status }) => status === 'menunggu_klien')).toBe(true);
      expect(statuses(await answer(rawToken, items.map((item) => [item, 'setuju'])))).toEqual(Array(40).fill('tersimpan'));
      const decisions = await db().select().from(reviewDecisions);
      expect(decisions.map(({ itemRef }) => itemRef).sort()).toEqual(items.map(({ id }) => id).sort());
      expect((await getReviewByToken(rawToken))!.state).toBe('diputuskan');
    });

    it('refuses content of someone else, missing content, and content that is not ready', async () => {
      const [client, other] = [await addClient(), await addClient({ name: 'PT Contoh Dua' })];
      const [mine, theirs] = [await add(client.id), await add(other.id)];
      const request = (...itemIds: string[]) => requestContentReview({ clientId: client.id, itemIds }, state.actor, op());
      expect(await request(mine.id, theirs.id)).toEqual(refused('mixed_clients'));
      expect(await request(mine.id, op())).toEqual(refused('content_not_found'));
      const idea = await add(client.id, { status: 'ide' });
      expect(await request(mine.id, idea.id)).toEqual(refused('content_not_ready'));
      expect((await now(mine.id)).status).toBe('dikerjakan');
      expect(await db().select().from(reviewLinks)).toEqual([]);
    });

    it('shows the client only what it approves, by date, and gives the token once', async () => {
      const client = await addClient();
      const late = await add(client.id, { title: 'Akhir', plannedOn: '2027-01-20', brief: 'Rahasia internal' });
      const none = await add(client.id, { title: 'Tanpa tanggal', plannedOn: null });
      const early = await add(client.id, { title: 'Awal', plannedOn: '2027-01-02' });
      const operationId = op();
      const ask = () =>
        requestContentReview({ clientId: client.id, itemIds: [late.id, none.id, early.id] }, state.actor, operationId);
      const first = await done(ask());
      expect(await ask()).toEqual({ ok: true, replayed: true, value: { linkId: first.linkId, rawToken: null } });
      const snapshot = (await getReviewByToken(first.rawToken!))!.link.snapshot as { items: { title: string }[] };
      expect(snapshot.items.map(({ title }) => title)).toEqual(['Awal', 'Akhir', 'Tanpa tanggal']);
      expect(JSON.stringify(snapshot)).not.toContain('Rahasia internal');
    });

    it('carries out four approvals and two revisions, also in two visits', async () => {
      const client = await addClient();
      const items = await Promise.all(Array.from({ length: 6 }, (_, n) => add(client.id, { title: `Konten ${n}` })));
      const { rawToken } = await send(client.id, items);
      expect(statuses(await answer(rawToken, items.slice(0, 3).map((item) => [item, 'setuju'])))).toEqual(Array(3).fill('tersimpan'));
      expect((await getReviewByToken(rawToken))!.state).toBe('aktif');
      const rest = items.slice(3).map((item, n): [typeof item, ReviewDecision] => [item, n === 0 ? 'setuju' : 'revisi']);
      expect(statuses(await answer(rawToken, rest))).toEqual(Array(3).fill('tersimpan'));
      const after = await Promise.all(items.map(({ id }) => now(id)));
      expect(after.map(({ status, clientNote }) => [status, clientNote])).toEqual([
        ...Array(4).fill(['disetujui', null]),
        ...Array(2).fill(['dikerjakan', 'Ganti musiknya']),
      ]);
      expect(statuses(await answer(rawToken, [[items[0]!, 'revisi']]))).toEqual(['already_decided']);
      // Content is approved or revised, never rejected.
      expect(statuses(await answer(rawToken, [[items[0]!, 'tolak']]))).toBe('invalid');
    });

    it.each([
      ['title', { title: 'Judul lain' }],
      ['caption', { caption: 'Teks lain' }],
      ['asset', { assetUrl: 'https://contoh.test/lain' }],
      ['date', { plannedOn: '2027-01-09' }],
    ])('closes the answer for one item when its %s changes', async (_name, more) => {
      const client = await addClient();
      const [changed, same] = [await add(client.id), await add(client.id)];
      const { rawToken } = await send(client.id, [changed, same]);
      await done(change(await now(changed.id), more));
      expect(statuses(await answer(rawToken, [[changed, 'setuju'], [same, 'setuju']]))).toEqual(['closed', 'tersimpan']);
      expect([(await now(changed.id)).status, (await now(same.id)).status]).toEqual(['menunggu_klien', 'disetujui']);
    });

    it('leaves the answer open for what the client does not see, and closes it for content that moved', async () => {
      const client = await addClient();
      const [same, cancelled, moved, open] = [await add(client.id), await add(client.id), await add(client.id), await add(client.id)];
      const { rawToken } = await send(client.id, [same, cancelled, moved, open]);
      await done(change(await now(same.id), { plannedTime: '10:00', brief: 'Baru', plannedOn: '2027-01-05' }));
      await done(cancelContentItem(cancelled.id, 2, state.actor, op()));
      await done(move(await now(moved.id), { status: 'dijadwalkan', confirmSkipApproval: true }));
      const answers = [same, cancelled, moved, open].map((item): [typeof item, ReviewDecision] => [item, 'setuju']);
      expect(statuses(await answer(rawToken, answers))).toEqual(['tersimpan', 'closed', 'closed', 'tersimpan']);
      expect([(await now(cancelled.id)).status, (await now(moved.id)).status]).toEqual(['batal', 'dijadwalkan']);
    });

    it('moves waiting content to a new link', async () => {
      const client = await addClient();
      const [first, second] = [await add(client.id), await add(client.id)];
      const old = await send(client.id, [first, second]);
      const next = await send(client.id, [first]);
      expect(statuses(await answer(old.rawToken, [[first, 'setuju'], [second, 'setuju']]))).toEqual(['closed', 'tersimpan']);
      expect(statuses(await answer(next.rawToken, [[first, 'revisi']]))).toEqual(['tersimpan']);
      // A link whose content all moved is closed. One with an answer stays readable.
      const third = await add(client.id);
      const [emptied, latest] = [await send(client.id, [third]), await send(client.id, [third])];
      expect((await getReviewByToken(emptied.rawToken))!.state).toBe('dicabut');
      expect((await getReviewByToken(old.rawToken))!.state).toBe('aktif');
      expect(await reissueReviewLink(emptied.linkId, state.actor, op())).toEqual(refused('link_replaced'));
      const again = await done(reissueReviewLink(latest.linkId, state.actor, op()));
      expect(statuses(await answer(latest.rawToken, [[third, 'setuju']]))).toBe('not_found');
      expect((await revokeReviewLink(latest.linkId, 'manual', state.actor)).ok).toBe(true);
      expect(statuses(await answer(again.rawToken!, [[third, 'setuju']]))).toBe('closed');
    });

    it('gives no new token to a link without anything to answer', async () => {
      const client = await addClient();
      const item = await add(client.id);
      const { linkId } = await send(client.id, [item]);
      await done(move(await now(item.id), { status: 'dikerjakan' }));
      expect(await reissueReviewLink(linkId, state.actor, op())).toEqual(refused('content_not_waiting'));
    });

    it('says which content the client can still answer, and which has to be sent again', async () => {
      const client = await addClient();
      const items = [await add(client.id), await add(client.id, { title: 'Promo' }), await add(client.id, { title: 'Kuis' })];
      const [edited, same, moved] = items as [ContentItemRecord, ContentItemRecord, ContentItemRecord];
      expect(edited.needsResend).toBe(false);
      const { linkId } = await send(client.id, items);
      expect((await answerableContentIds(linkId)).sort()).toEqual(items.map(({ id }) => id).sort());
      await done(change(await now(edited.id), { caption: 'Baru' }));
      await done(change(await now(same.id), { brief: 'Hanya untuk tim' }));
      await done(move(await now(moved.id), { status: 'dikerjakan' }));
      expect(await answerableContentIds(linkId)).toEqual([same.id]);
      const needs = async ({ id }: { id: string }) => (await now(id)).needsResend;
      expect([await needs(edited), await needs(same), await needs(moved)]).toEqual([true, false, false]);
      await send(client.id, [edited]);
      expect(await needs(edited)).toBe(false);
      await revokeReviewLink(linkId, 'manual', state.actor);
      expect(await needs(same)).toBe(true);
    });

    it('takes an answer and a change of the same item one after the other', async () => {
      const client = await addClient();
      const item = await add(client.id);
      const { rawToken } = await send(client.id, [item]);
      const waiting = await now(item.id);
      const [edited, late] = await overlap(
        client.id,
        () => change(waiting, { title: 'Judul lain' }),
        () => answer(rawToken, [[item, 'setuju']]),
      );
      expect([edited.ok, statuses(late)]).toEqual([true, 'closed']);
      const again = await send(client.id, [item]);
      const [answered, stale] = await overlap(
        client.id,
        () => answer(again.rawToken, [[item, 'setuju']]),
        async () => change(waiting, { title: 'Judul ketiga' }, 4),
      );
      expect([statuses(answered), stale.ok]).toEqual([['tersimpan'], false]);
    });
  });

  it('removes all content of someone who is anonymized, and what they answered', async () => {
    const client = await addClient();
    const item = await add(client.id);
    const { rawToken } = await send(client.id, [item]);
    await answer(rawToken, [[item, 'revisi']]);
    await done(anonymizeClient(client.id, state.actor, op()));
    expect(await db().select().from(contentItems)).toEqual([]);
    const text = JSON.stringify([await db().select().from(reviewLinks), await db().select().from(reviewDecisions)]);
    for (const secret of ['Proses produksi', 'Ganti musiknya', 'Budi Contoh']) expect(text).not.toContain(secret);
    expect((await getReviewByToken(rawToken))!.state).toBe('dicabut');
    expect(await saveContentItem(input(client.id), state.actor, crypto.randomUUID())).toEqual(refused('client_anonymized'));
  });
});
