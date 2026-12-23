import crypto from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { todayJakarta } from '@colonyhub/content/business';
import {
  addLeadActivity,
  businessAudit,
  businessOperations,
  clients,
  expireProposals,
  getClient,
  getLead,
  getPostgresDb,
  getProposal,
  getReviewByToken,
  getReviewLinkKind,
  leadSourceFunnel,
  markReviewOpened,
  proposalVersions,
  reissueReviewLink,
  reviewDecisions,
  reviewLinks,
  revokeReviewLink,
  sendProposal,
  submitReviewDecisions,
  updateLead,
} from '../../index';
import { databaseUrl, done, op, refused } from './client-fixtures';
import { answer, answered, CLOSED, decide, stored, useProposalDatabase } from './proposal-fixtures';

describe.skipIf(!databaseUrl)('client links', () => {
  const { state, addClient, addLead, addSent, addReportLink, edit, proposalNow, overlap } = useProposalDatabase();
  const db = () => getPostgresDb();
  const linkRow = async (id: string) => (await db().select().from(reviewLinks).where(eq(reviewLinks.id, id)))[0]!;
  const decisionRows = () => db().select().from(reviewDecisions).orderBy(asc(reviewDecisions.createdAt));
  const versionRows = () => db().select().from(proposalVersions).orderBy(asc(proposalVersions.sentAt));
  const reissue = (id: string, operationId = op()) => reissueReviewLink(id, state.actor, operationId);
  const stateOf = async (rawToken: string) => (await getReviewByToken(rawToken))?.state ?? null;
  const NOT_FOUND = { ok: false, reason: 'not_found' };

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('getReviewByToken', () => {
    it('opens the link with its own token only', async () => {
      const { rawToken, linkId } = await addSent();
      expect(await getReviewByToken(rawToken)).toMatchObject({
        state: 'aktif',
        link: { id: linkId, kind: 'proposal', locale: 'id', snapshot: { versionNo: 1, content: { title: 'Website perusahaan' } } },
        decisions: [],
      });
      for (const place of [0, 20, 42]) {
        const other = rawToken[place] === 'A' ? 'B' : 'A';
        expect(await getReviewByToken(rawToken.slice(0, place) + other + rawToken.slice(place + 1))).toBeNull();
      }
      const { tokenHash } = await linkRow(linkId);
      for (const wrong of ['', tokenHash, `${rawToken}=`, `${rawToken}\0`, "' OR 1=1", 'x'.repeat(100_000)]) {
        expect(await getReviewByToken(wrong)).toBeNull();
        expect(await decide(wrong, 'setuju')).toEqual(NOT_FOUND);
      }
      expect(JSON.stringify(await getReviewByToken(rawToken))).not.toContain(tokenHash);
    });

    it('shows the version that was sent, not what became of the proposal', async () => {
      const { rawToken, proposal } = await addSent();
      await state.sql`UPDATE proposals SET title = 'Lain', draft_json = '{}' WHERE id = ${proposal.id}`;
      await state.sql`UPDATE clients SET name = 'Lain'`;
      expect(await getReviewByToken(rawToken)).toMatchObject({
        link: { snapshot: { clientName: 'PT Contoh Satu', content: proposal.draftJson } },
      });
    });

    it('keeps the document and the answer readable after a decision, also when the date has passed', async () => {
      const { rawToken, proposal } = await addSent();
      await decide(rawToken, 'setuju');
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60 * 24 * 60 * 60 * 1000 });
      expect(await getReviewByToken(rawToken)).toMatchObject({
        state: 'diputuskan',
        link: { snapshot: { number: proposal.number } },
        decisions: [{ itemRef: 'utama', decision: 'setuju', decidedByName: 'Budi Contoh', decidedAt: expect.any(Date) }],
      });
    });

    it('gives no content once a link has expired or was revoked', async () => {
      const [late, revoked] = [await addSent(), await addSent()];
      await revokeReviewLink(revoked.linkId, 'manual', state.actor);
      expect(await getReviewByToken(revoked.rawToken)).toMatchObject({ state: 'dicabut', link: { snapshot: null } });
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60 * 24 * 60 * 60 * 1000 });
      expect(await getReviewByToken(late.rawToken)).toMatchObject({ state: 'kedaluwarsa', link: { snapshot: null } });
    });

    it('changes nothing, however often it is read', async () => {
      const { rawToken, linkId, proposal } = await addSent();
      const before = await linkRow(linkId);
      for (let n = 0; n < 3; n += 1) await getReviewByToken(rawToken);
      expect(await linkRow(linkId)).toEqual(before);
      expect(await proposalNow(proposal.id)).toEqual(proposal);
    });
  });

  it('notes the first time that a link was opened', async () => {
    const { rawToken, linkId } = await addSent();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T03:00:00Z') });
    await markReviewOpened(rawToken);
    vi.setSystemTime(new Date('2026-12-25T03:00:00Z'));
    await markReviewOpened(rawToken);
    expect((await linkRow(linkId)).firstOpenedAt).toEqual(new Date('2026-12-24T03:00:00Z'));
    await markReviewOpened('tidak dikenal');
  });

  describe('submitReviewDecisions', () => {
    it('approval: the proposal is approved, the lead won and the client a client', async () => {
      const { rawToken, proposal, lead, linkId } = await addSent();
      await db().update(clients).set({ lastActivityOn: '2026-01-05' });
      expect(await decide(rawToken, 'setuju', { note: 'Lanjut' })).toEqual(stored());
      const approved = await proposalNow(proposal.id);
      expect(approved).toMatchObject({ status: 'disetujui', decidedAt: expect.any(Date), revision: 3 });
      expect(await getLead(lead.id)).toMatchObject({ stage: 'menang', closedAt: expect.any(Date), revision: 3 });
      const { client } = (await getClient(lead.clientId))!;
      expect(client.stage).toBe('klien');
      expect(client.lastActivityOn).not.toBe('2026-01-05');
      expect(await decisionRows()).toMatchObject([
        { linkId, itemRef: 'utama', decision: 'setuju', note: 'Lanjut', decidedByName: 'Budi Contoh', decidedAt: approved.decidedAt },
      ]);
    });

    it('is written down as the client, without the name or the note', async () => {
      const { rawToken } = await addSent();
      await decide(rawToken, 'setuju', { note: 'Rahasia' }, 'Nama Rahasia');
      const entries = await db().select().from(businessAudit).where(eq(businessAudit.actorLabel, 'klien'));
      expect(entries.map(({ action }) => action).sort()).toEqual([
        'client.update',
        'lead.update',
        'project.create',
        'proposal.approve',
        'review_link.answer',
      ]);
      expect(new Set(entries.map(({ actorId, correlationId }) => `${actorId} ${correlationId}`)).size).toBe(1);
      expect(entries[0]!.actorId).toBeNull();
      expect(JSON.stringify([await db().select().from(businessAudit), await db().select().from(businessOperations)])).not.toContain(
        'Rahasia',
      );
    });

    it('a request to revise or a rejection keeps the note and leaves the lead open', async () => {
      for (const [decision, status] of [['revisi', 'revisi'], ['tolak', 'ditolak']] as const) {
        const { rawToken, proposal, lead } = await addSent();
        expect(await decide(rawToken, decision, { note: 'Harga <script>' })).toEqual(stored());
        expect(await proposalNow(proposal.id)).toMatchObject({ status, decidedAt: expect.any(Date) });
        expect((await decisionRows()).at(-1)).toMatchObject({ decision, note: 'Harga <script>' });
        expect(await getLead(lead.id)).toMatchObject({ stage: 'proposal', closedAt: null });
        expect((await getClient(lead.clientId))!.client.stage).toBe('prospek');
      }
    });

    it('answers the same answer with diulang and another one with already_decided', async () => {
      const { rawToken, proposal } = await addSent();
      await decide(rawToken, 'revisi');
      const before = [await proposalNow(proposal.id), await decisionRows()];
      expect(await decide(rawToken, 'revisi')).toEqual(answered('diulang'));
      for (const other of [
        decide(rawToken, 'setuju'),
        decide(rawToken, 'revisi', { note: 'Yang lain' }),
        decide(rawToken, 'revisi', {}, 'Orang Lain'),
      ]) {
        expect(await other).toEqual(answered('already_decided'));
      }
      expect([await proposalNow(proposal.id), await decisionRows()]).toEqual(before);
    });

    it('takes a name with composed and with separate accents as the same name', async () => {
      const { rawToken } = await addSent();
      expect(await decide(rawToken, 'setuju', {}, 'Rene\u0301 Contoh')).toEqual(stored());
      expect(await decide(rawToken, 'setuju', {}, 'Ren\u00e9 Contoh')).toEqual(answered('diulang'));
      expect(await decide(rawToken, 'setuju', {}, 'Rene Contoh')).toEqual(answered('already_decided'));
      expect(await decisionRows()).toMatchObject([{ decidedByName: 'Ren\u00e9 Contoh' }]);
    });

    it('stores one answer when it arrives twice at the same moment', async () => {
      const { rawToken, lead } = await addSent();
      const approve = () => decide(rawToken, 'setuju');
      expect(await overlap(lead.clientId, approve, approve)).toEqual([stored(), answered('diulang')]);
      expect(await decisionRows()).toHaveLength(1);
    });

    it('recognizes a repeated answer after midnight', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-31T16:59:59.999Z') });
      const [inTime, tooLate] = [await addSent({ validUntil: '2027-01-31' }), await addSent({ validUntil: '2027-01-31' })];
      expect(await decide(inTime.rawToken, 'setuju')).toEqual(stored());
      vi.setSystemTime(new Date('2027-01-31T17:00:00.000Z'));
      // The daily job has not run yet.
      expect((await proposalNow(tooLate.proposal.id)).status).toBe('terkirim');
      expect(await decide(tooLate.rawToken, 'setuju')).toEqual(CLOSED);
      expect(await decide(inTime.rawToken, 'setuju')).toEqual(answered('diulang'));
      expect((await proposalNow(tooLate.proposal.id)).status).toBe('terkirim');
    });

    it('looks at the clock when it is its turn, not when it arrived', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-31T16:59:59.999Z') });
      const { rawToken, lead } = await addSent({ validUntil: '2027-01-31' });
      const [result] = await overlap(lead.clientId, async () => {
        const running = decide(rawToken, 'setuju');
        vi.setSystemTime(new Date('2027-01-31T17:00:00.000Z'));
        return running;
      });
      expect(result).toEqual(CLOSED);
    });

    it('is closed once the proposal is marked as expired', async () => {
      const { rawToken } = await addSent();
      await expireProposals('2099-01-01');
      expect(await decide(rawToken, 'setuju')).toEqual(CLOSED);
    });

    it('refuses what does not belong to a proposal, before anything is stored', async () => {
      const { rawToken, proposal } = await addSent();
      const submit = (decisions: ReturnType<typeof answer>[], name = 'Budi Contoh') =>
        submitReviewDecisions({ rawToken, name, decisions });
      for (const attempt of [
        submit([answer('setuju')], ' '),
        submit([]),
        submit([answer('revisi', { note: null })]),
        submit([answer('setuju'), answer('tolak')]),
        submit([answer('setuju', { itemRef: 'lain' })]),
        submit([answer('setuju'), answer('setuju', { itemRef: 'lain' })]),
        submit([answer('setuju', { payload: { price: 1 } })]),
      ]) {
        expect(await attempt).toEqual({ ok: false, reason: 'invalid' });
      }
      expect(await decisionRows()).toEqual([]);
      expect(await proposalNow(proposal.id)).toEqual(proposal);
    });

    it('wins a lead that someone had marked as lost, because the client did say yes', async () => {
      const { rawToken, lead, proposal } = await addSent();
      const lost = await done(updateLead(lead.id, { stage: 'kalah', lostReason: 'Anggaran' }, 2, state.actor, op()));
      expect(await decide(rawToken, 'setuju')).toEqual(stored());
      expect((await proposalNow(proposal.id)).status).toBe('disetujui');
      const won = (await getLead(lead.id))!;
      expect(won).toMatchObject({ stage: 'menang', lostReason: null, reachedStage: 'proposal', revision: lost.revision + 1 });
      expect(won.closedAt!.getTime()).toBeGreaterThan(lost.closedAt!.getTime());
      expect((await getClient(lead.clientId))!.client.stage).toBe('klien');
      const [entry] = await db()
        .select()
        .from(businessAudit)
        .where(and(eq(businessAudit.entityId, lead.id), eq(businessAudit.actorLabel, 'klien')));
      expect(entry).toMatchObject({ action: 'lead.update', actorId: null, fields: ['stage', 'lostReason'] });
      const month = todayJakarta().slice(0, 7);
      expect((await leadSourceFunnel({ from: month, to: month }))[0]).toMatchObject({ masuk: 1, menang: 1 });
    });

    it('leaves a lost lead lost when the client asks for a revision or says no', async () => {
      for (const decision of ['revisi', 'tolak'] as const) {
        const { rawToken, lead } = await addSent();
        await done(updateLead(lead.id, { stage: 'kalah', lostReason: 'Anggaran' }, 2, state.actor, op()));
        const before = await getLead(lead.id);
        expect(await decide(rawToken, decision)).toEqual(stored());
        expect(await getLead(lead.id)).toEqual(before);
      }
    });

    it('leaves a lead that is already won as it is, and makes an archived client a client again', async () => {
      const { rawToken, lead } = await addSent();
      await done(updateLead(lead.id, { stage: 'menang' }, 2, state.actor, op()));
      await db().update(clients).set({ stage: 'arsip' });
      const before = await getLead(lead.id);
      expect(await decide(rawToken, 'setuju')).toEqual(stored());
      expect(await getLead(lead.id)).toEqual(before);
      expect((await getClient(lead.clientId))!.client.stage).toBe('klien');
    });

    it('never takes the token of version 1 for version 2', async () => {
      const first = await addSent();
      const draft = await done(edit(first.proposal));
      const second = await done(sendProposal(draft.id, draft.revision, state.actor, op()));
      const refusedForBoth = async () => {
        expect(await decide(first.rawToken, 'setuju')).toEqual(CLOSED);
        expect(await proposalNow(draft.id)).toMatchObject({ status: 'terkirim', currentVersion: 2 });
        expect(await decisionRows()).toEqual([]);
      };
      await refusedForBoth();
      // The version alone is enough, even if the old link were open.
      await db().update(reviewLinks).set({ revokedAt: null, revokeReason: null }).where(eq(reviewLinks.id, first.linkId));
      await refusedForBoth();
      expect(await decide(second.rawToken!, 'setuju')).toEqual(stored());
    });

    it('undoes the answer when its consequences cannot be stored', async () => {
      const { rawToken, proposal } = await addSent();
      await state.sql.unsafe(`
        CREATE FUNCTION fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'rusak'; END $$;
        CREATE TRIGGER fail BEFORE UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION fail();`);
      await expect(decide(rawToken, 'setuju')).rejects.toThrow();
      expect(await decisionRows()).toEqual([]);
      expect(await proposalNow(proposal.id)).toEqual(proposal);
      await state.sql`DROP TRIGGER fail ON leads`;
      expect(await decide(rawToken, 'setuju')).toEqual(stored());
    });

    it('lets exactly one of an approval and an edit win, in either order', async () => {
      const one = await addSent();
      expect(await overlap(one.lead.clientId, () => decide(one.rawToken, 'setuju'), () => edit(one.proposal))).toEqual([
        stored(),
        { ok: false, reason: 'conflict', currentRevision: 3 },
      ]);
      expect(await proposalNow(one.proposal.id)).toMatchObject({ status: 'disetujui', title: 'Website perusahaan' });

      const two = await addSent();
      const [saved, late] = await overlap(two.lead.clientId, () => edit(two.proposal), () => decide(two.rawToken, 'setuju'));
      expect([saved.ok, late]).toEqual([true, CLOSED]);
      expect(await proposalNow(two.proposal.id)).toMatchObject({ status: 'draft', title: 'Judul baru' });
    });

    it('answers closed for a kind that has no page yet', async () => {
      const client = await addClient();
      const { rawToken } = await addReportLink(client.id);
      expect(await decide(rawToken, 'setuju')).toEqual(CLOSED);
      expect(await decisionRows()).toEqual([]);
    });
  });

  describe('reissueReviewLink', () => {
    it('puts a new token in the same link, and the old one is unknown from then on', async () => {
      const { rawToken, linkId, proposal } = await addSent();
      const before = await linkRow(linkId);
      const again = await done(reissue(linkId));
      expect(again).toEqual({ linkId, rawToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
      expect(again.rawToken).not.toBe(rawToken);
      const { tokenHash, updatedAt, ...same } = before;
      const after = await linkRow(linkId);
      expect(after).toMatchObject(same);
      expect(after.tokenHash).not.toBe(tokenHash);
      expect(after.updatedAt.getTime()).toBeGreaterThanOrEqual(updatedAt.getTime());
      expect(await proposalNow(proposal.id)).toEqual(proposal);
      expect(await getReviewByToken(rawToken)).toBeNull();
      expect(await decide(rawToken, 'setuju')).toEqual(NOT_FOUND);
      expect(await decide(again.rawToken!, 'setuju')).toEqual(stored());
    });

    it('gives the token only the first time', async () => {
      const { linkId } = await addSent();
      const operationId = op();
      const results = await Promise.all([1, 2].map(() => reissue(linkId, operationId)));
      const tokens = results.map((result) => (result.ok ? result.value.rawToken : undefined));
      expect(tokens.filter((token) => token === null)).toHaveLength(1);
      expect(await stateOf(tokens.find(Boolean)!)).toBe('aktif');
      expect(await reissue(linkId, operationId)).toEqual({ ok: true, replayed: true, value: { linkId, rawToken: null } });
    });

    it('opens a link again that was revoked by hand', async () => {
      const { linkId } = await addSent();
      await revokeReviewLink(linkId, 'manual', state.actor);
      const { rawToken } = await done(reissue(linkId));
      expect(await linkRow(linkId)).toMatchObject({ revokedAt: null, revokeReason: null });
      expect(await stateOf(rawToken!)).toBe('aktif');
    });

    it('refuses a link that was answered, replaced or has expired', async () => {
      const decided = await addSent();
      await decide(decided.rawToken, 'tolak');
      expect(await reissue(decided.linkId)).toEqual(refused('link_decided'));

      const replaced = await addSent();
      await done(edit(replaced.proposal));
      expect(await reissue(replaced.linkId)).toEqual(refused('link_replaced'));

      const { linkId } = await addSent();
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60 * 24 * 60 * 60 * 1000 });
      expect(await reissue(linkId)).toEqual(refused('link_expired'));
      vi.useRealTimers();
      await expireProposals('2099-01-01');
      expect(await reissue(linkId)).toEqual(refused('link_expired'));
      expect(await reissue(crypto.randomUUID())).toEqual(NOT_FOUND);
      expect(await reissue('x')).toEqual(NOT_FOUND);
    });

    it('refuses a kind that has no page yet', async () => {
      const client = await addClient();
      const { linkId } = await addReportLink(client.id);
      expect(await reissue(linkId)).toEqual(refused('review_kind_unsupported'));
    });

    it('closes the old token for an answer that is waiting', async () => {
      const { linkId, lead, rawToken, proposal } = await addSent();
      const [again, late] = await overlap(lead.clientId, () => reissue(linkId), () => decide(rawToken, 'setuju'));
      expect([again.ok, late]).toEqual([true, NOT_FOUND]);
      expect((await proposalNow(proposal.id)).status).toBe('terkirim');
      const other = await addSent();
      const results = await overlap(other.lead.clientId, () => decide(other.rawToken, 'setuju'), () => reissue(other.linkId));
      expect(results).toEqual([stored(), refused('link_decided')]);
    });
  });

  describe('revokeReviewLink', () => {
    it('closes the link and leaves the proposal as it is', async () => {
      const { linkId, rawToken, proposal } = await addSent();
      expect(await revokeReviewLink(linkId, 'manual', state.actor)).toEqual({ ok: true, value: { linkId } });
      const first = await linkRow(linkId);
      expect(first).toMatchObject({ revokeReason: 'manual', revokedAt: expect.any(Date) });
      expect(await decide(rawToken, 'setuju')).toEqual(CLOSED);
      expect(await proposalNow(proposal.id)).toEqual(proposal);
      expect(await revokeReviewLink(linkId, 'manual', state.other)).toEqual({ ok: true, value: { linkId } });
      expect(await linkRow(linkId)).toEqual(first);
      const entries = await db().select().from(businessAudit).where(eq(businessAudit.action, 'review_link.revoke'));
      expect(entries).toMatchObject([{ entityId: linkId, actorId: state.actor.userId }]);
    });

    it('refuses a link that was answered, so the client keeps what it agreed to', async () => {
      for (const decision of ['setuju', 'revisi', 'tolak'] as const) {
        const { linkId, rawToken } = await addSent();
        await decide(rawToken, decision);
        const before = await linkRow(linkId);
        expect(await revokeReviewLink(linkId, 'manual', state.actor)).toEqual(refused('link_decided'));
        expect(await linkRow(linkId)).toEqual(before);
        expect(await stateOf(rawToken)).toBe('diputuskan');
      }
    });

    it('closes an answered link once that is confirmed, and keeps the answer', async () => {
      for (const decision of ['setuju', 'revisi', 'tolak'] as const) {
        const { linkId, rawToken, proposal } = await addSent();
        await decide(rawToken, decision);
        const before = [await proposalNow(proposal.id), await decisionRows(), await versionRows()];
        const link = await linkRow(linkId);
        const confirmed = { confirmDecided: true };
        expect(await revokeReviewLink(linkId, 'manual', state.actor, confirmed)).toEqual({ ok: true, value: { linkId } });
        const closed = await linkRow(linkId);
        expect(closed).toEqual({ ...link, revokedAt: expect.any(Date), revokeReason: 'manual', updatedAt: expect.any(Date) });
        expect(await getReviewByToken(rawToken)).toMatchObject({ state: 'dicabut', link: { snapshot: null }, decisions: [] });
        expect(await decide(rawToken, decision)).toEqual(CLOSED);
        expect(await reissue(linkId)).toEqual(refused('link_decided'));

        expect(await revokeReviewLink(linkId, 'manual', state.other, confirmed)).toEqual({ ok: true, value: { linkId } });
        expect(await linkRow(linkId)).toEqual(closed);
        expect([await proposalNow(proposal.id), await decisionRows(), await versionRows()]).toEqual(before);
        expect((await getProposal(proposal.id))!.links).toMatchObject([
          { id: linkId, state: 'dicabut', decisions: [{ decision, decidedByName: 'Budi Contoh' }] },
        ]);
      }
    });

    it('waits for an answer that is on its way, then refuses', async () => {
      const { linkId, rawToken, lead } = await addSent();
      const results = await overlap(
        lead.clientId,
        () => decide(rawToken, 'setuju'),
        () => revokeReviewLink(linkId, 'manual', state.actor),
      );
      expect(results).toEqual([stored(), refused('link_decided')]);
    });

    it('never makes a replaced link one that can be opened again', async () => {
      const { linkId } = await addSent();
      await revokeReviewLink(linkId, 'manual', state.actor);
      await revokeReviewLink(linkId, 'diganti', state.actor);
      await revokeReviewLink(linkId, 'manual', state.actor);
      expect((await linkRow(linkId)).revokeReason).toBe('diganti');
    });

    it('works for every kind, and says when there is no such link', async () => {
      const client = await addClient();
      const report = await addReportLink(client.id);
      expect(await getReviewLinkKind(report.linkId)).toBe('report');
      expect(await revokeReviewLink(report.linkId, 'manual', state.actor)).toMatchObject({ ok: true });
      expect(await stateOf(report.rawToken)).toBe('dicabut');
      for (const id of [crypto.randomUUID(), 'x']) {
        expect(await revokeReviewLink(id, 'manual', state.actor)).toEqual(NOT_FOUND);
        expect(await getReviewLinkKind(id)).toBeNull();
      }
    });
  });

  it('waits for the client before anything else, like every other change to that client', async () => {
    const { rawToken, lead } = await addSent();
    const results = await overlap(
      lead.clientId,
      () => addLeadActivity(lead.id, { happenedOn: '2026-01-05', channel: 'email', summary: 'Contoh' }, state.actor, op()),
      () => decide(rawToken, 'setuju'),
      () => updateLead(lead.id, { title: 'Baru' }, 2, state.actor, op()),
    );
    expect(results).toMatchObject([{ ok: true }, stored(), { ok: false, reason: 'conflict', currentRevision: 3 }]);
    expect(await addLead()).toBeTruthy();
  });
});
