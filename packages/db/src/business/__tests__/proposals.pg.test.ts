import crypto from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endOfDayJakarta, shiftDate, todayJakarta, type ProposalDraft } from '@colonyhub/content/business';
import {
  anonymizeClient,
  businessAudit,
  businessOperations,
  cancelProposal,
  clients,
  documentCounters,
  expireProposals,
  getClient,
  getLead,
  getPostgresDb,
  getProposal,
  getReviewByToken,
  getSentVersion,
  listClients,
  listProposals,
  proposals,
  proposalVersions,
  reissueReviewLink,
  reviewDecisions,
  reviewLinks,
  revokeReviewLink,
  saveClient,
  saveProposal,
  sendProposal,
  updateLead,
} from '../../index';
import { canonicalJson, contentHash } from '../canonical-json';
import { clientInput, databaseUrl, done, op, refused } from './client-fixtures';
import { CLOSED, decide, readyDraft, stored, useProposalDatabase } from './proposal-fixtures';

const today = todayJakarta();
const year = today.slice(0, 4);
const until = shiftDate(today, { days: 30 });

describe.skipIf(!databaseUrl)('proposals', () => {
  const { state, addClient, addContact, addLead, addDraft, addSent, addReportLink, edit, proposalNow, endProjects, overlap } =
    useProposalDatabase();
  const db = () => getPostgresDb();
  const input = (clientId: string, overrides: Record<string, unknown> = {}) => ({
    clientId,
    leadId: null as string | null,
    draft: readyDraft(),
    validUntil: until as string | null,
    ...overrides,
  });
  const send = (id: string, revision: number, operationId = op()) => sendProposal(id, revision, state.actor, operationId);
  const versionsOf = (id: string) =>
    db().select().from(proposalVersions).where(eq(proposalVersions.proposalId, id)).orderBy(asc(proposalVersions.versionNo));
  const linksOf = (id: string) =>
    db().select().from(reviewLinks).where(eq(reviewLinks.targetId, id)).orderBy(asc(reviewLinks.createdAt));
  const auditOf = (id: string) =>
    db().select().from(businessAudit).where(eq(businessAudit.entityId, id)).orderBy(asc(businessAudit.createdAt));

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('saveProposal', () => {
    it('makes a draft and takes title, model and language from its content', async () => {
      const lead = await addLead();
      const draft = readyDraft({ title: 'Kampanye', model: 'grow', locale: 'en' });
      const saved = await done(saveProposal(input(lead.clientId, { leadId: lead.id, draft }), state.actor, op()));
      expect(saved).toMatchObject({
        clientId: lead.clientId,
        leadId: lead.id,
        number: null,
        title: 'Kampanye',
        model: 'grow',
        locale: 'en',
        status: 'draft',
        draftJson: draft,
        currentVersion: 0,
        validUntil: until,
        revision: 1,
      });
      expect(await auditOf(saved.id)).toMatchObject([{ action: 'proposal.create', actorId: state.actor.userId }]);
    });

    it('counts a new proposal as activity of the client', async () => {
      const client = await addClient();
      await db().update(clients).set({ lastActivityOn: '2026-01-05' }).where(eq(clients.id, client.id));
      await done(saveProposal(input(client.id), state.actor, op()));
      expect((await getClient(client.id))!.client.lastActivityOn).toBe(today);
    });

    it('stores one proposal when the same request arrives twice', async () => {
      const client = await addClient();
      const operationId = op();
      const body = input(client.id);
      const results = await Promise.all([1, 2].map(() => saveProposal(body, state.actor, operationId)));
      expect(results.map((result) => result.ok && result.replayed).sort()).toEqual([false, true]);
      expect(await db().$count(proposals)).toBe(1);
    });

    it('changes the revision it was shown and audits only field names', async () => {
      const { proposal } = await addDraft();
      expect(await done(edit(proposal))).toMatchObject({ title: 'Judul baru', revision: 2, status: 'draft' });
      expect(await edit(proposal, 'Judul lama')).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
      const same = await proposalNow(proposal.id);
      await done(edit(same, same.title));
      expect((await auditOf(proposal.id)).map(({ action, fields }) => [action, fields])).toEqual([
        ['proposal.create', []],
        ['proposal.update', ['draft']],
        // Postgres gives the keys back in another order, which is not a change.
        ['proposal.update', []],
      ]);
    });

    it('takes only a lead of the same client, and never moves to another client', async () => {
      const [mine, other] = [await addLead(), await addLead({ clientName: 'Toko Contoh', contact: 'toko@contoh.test' })];
      const save = (more: Record<string, unknown>) => saveProposal(input(mine.clientId, more), state.actor, op());
      for (const leadId of [other.id, crypto.randomUUID()]) expect(await save({ leadId })).toEqual(refused('lead_not_found'));
      const { proposal } = await addDraft({ lead: mine });
      const change = { id: proposal.id, expectedRevision: 1 };
      expect(await save({ ...change, leadId: other.id })).toEqual(refused('lead_not_found'));
      expect(await save({ ...change, clientId: other.clientId })).toEqual(refused('client_fixed'));
      expect(await done(save({ ...change, clientId: mine.clientId.toUpperCase() }))).toMatchObject({ leadId: null });
      expect(await save({ id: crypto.randomUUID(), expectedRevision: 1 })).toEqual({ ok: false, reason: 'not_found' });
      expect(await saveProposal(input(crypto.randomUUID()), state.actor, op())).toEqual({ ok: false, reason: 'not_found' });
    });

    it('turns a sent proposal back into a draft and closes its link', async () => {
      const { proposal, linkId, rawToken } = await addSent();
      const draft = await done(edit(proposal));
      expect(draft).toMatchObject({ status: 'draft', number: proposal.number, currentVersion: 1, decidedAt: null });
      expect(await linksOf(proposal.id)).toMatchObject([{ id: linkId, revokeReason: 'diganti', revokedAt: expect.any(Date) }]);
      expect(await decide(rawToken, 'setuju')).toEqual(CLOSED);
      expect((await proposalNow(proposal.id)).status).toBe('draft');
      expect(await db().$count(reviewDecisions)).toBe(0);
      expect((await auditOf(linkId)).map(({ action }) => action)).toEqual(['review_link.create', 'review_link.revoke']);
    });

    it('closes for good a link that was revoked by hand, so an old version never opens again', async () => {
      const { proposal, linkId } = await addSent();
      await revokeReviewLink(linkId, 'manual', state.actor);
      const draft = await done(edit(proposal));
      const again = await done(send(draft.id, draft.revision));
      expect(await reissueReviewLink(linkId, state.actor, op())).toEqual(refused('link_replaced'));
      expect((await linksOf(proposal.id)).map(({ id, revokeReason }) => [id, revokeReason])).toEqual([
        [linkId, 'diganti'],
        [again.linkId, null],
      ]);
    });

    it('edits what was rejected, sent back or expired, and never what was approved or cancelled', async () => {
      for (const decision of ['revisi', 'tolak'] as const) {
        const { proposal, rawToken } = await addSent();
        await decide(rawToken, decision);
        expect(await done(edit(await proposalNow(proposal.id)))).toMatchObject({ status: 'draft', decidedAt: null });
      }
      const late = await addSent();
      await expireProposals(shiftDate(until, { days: 1 }));
      expect(await done(edit(await proposalNow(late.proposal.id)))).toMatchObject({ status: 'draft' });

      const { proposal, rawToken } = await addSent();
      await decide(rawToken, 'setuju');
      expect(await edit(await proposalNow(proposal.id))).toEqual(refused('proposal_final'));
      const cancelled = await done(cancelProposal((await addDraft()).proposal.id, 1, state.actor, op()));
      expect(await edit(cancelled)).toEqual(refused('proposal_final'));
    });
  });

  describe('sendProposal', () => {
    it('gives a number, locks version 1, makes a link and moves the lead, all at once', async () => {
      const { proposal, lead } = await addDraft();
      const sent = await done(send(proposal.id, 1));
      expect(sent.rawToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(sent.proposal).toMatchObject({ number: `PRO-${year}-0001`, currentVersion: 1, status: 'terkirim', revision: 2 });

      const [version, ...others] = await versionsOf(proposal.id);
      expect(others).toEqual([]);
      expect(version).toMatchObject({
        versionNo: 1,
        contentJson: proposal.draftJson,
        contentHash: contentHash(proposal.draftJson),
        onceTotal: 10_000_000,
        monthlyTotal: 0,
        sentBy: state.actor.userId,
      });
      const [link, ...moreLinks] = await linksOf(proposal.id);
      expect(moreLinks).toEqual([]);
      expect(link).toMatchObject({
        id: sent.linkId,
        kind: 'proposal',
        clientId: lead.clientId,
        locale: 'id',
        tokenHash: crypto.createHash('sha256').update(sent.rawToken!).digest('hex'),
        expiresAt: endOfDayJakarta(until),
        revokedAt: null,
        createdBy: state.actor.userId,
      });
      expect(await getLead(lead.id)).toMatchObject({ stage: 'proposal', reachedStage: 'proposal', closedAt: null, revision: 2 });
      expect((await getClient(lead.clientId))!.client.stage).toBe('prospek');
    });

    it('keeps in the link everything the client reads, with a hash that still fits what is stored', async () => {
      const { clientId } = await addLead();
      const update = { ...clientInput({ billingName: 'PT Contoh Satu Tbk' }), id: clientId, expectedRevision: 1 };
      await done(saveClient(update, state.actor, op()));
      const { proposal } = await addDraft({ lead: (await getClient(clientId))!.leads[0]! });
      const { rawToken } = await done(send(proposal.id, 1));
      const [link] = await linksOf(proposal.id);
      expect(link!.snapshotJson).toEqual({
        number: `PRO-${year}-0001`,
        versionNo: 1,
        clientName: 'PT Contoh Satu Tbk',
        sentOn: today,
        validUntil: until,
        content: proposal.draftJson,
      });
      expect(link!.snapshotHash).toBe(contentHash(link!.snapshotJson));
      expect(await getReviewByToken(rawToken!)).toMatchObject({ link: { snapshot: link!.snapshotJson } });
    });

    it('uses the name of the client when there is no billing name', async () => {
      const { proposal } = await addSent();
      expect((await linksOf(proposal.id))[0]!.snapshotJson).toMatchObject({ clientName: 'PT Contoh Satu' });
    });

    it('answers a retry without a second version, link or number, and without the token', async () => {
      const { proposal } = await addDraft();
      const operationId = op();
      const [first, second] = await Promise.all([1, 2].map(() => send(proposal.id, 1, operationId)));
      const third = await send(proposal.id, 1, operationId);
      const results = [first!, second!, third].map((result) => (result.ok ? result : null)!);
      expect(results.filter(({ replayed }) => !replayed)).toHaveLength(1);
      for (const { replayed, value } of results) {
        expect(value.rawToken === null).toBe(replayed);
        expect(value.linkId).toBe(results[0]!.value.linkId);
      }
      expect([await db().$count(proposalVersions), await db().$count(reviewLinks)]).toEqual([1, 1]);
      expect(await db().select().from(documentCounters)).toMatchObject([{ lastNo: 1 }]);
    });

    it('answers a retry with its own link, also when a newer version was sent since', async () => {
      const { proposal } = await addDraft();
      const operationId = op();
      const first = await done(send(proposal.id, 1, operationId));
      const draft = await done(edit(first.proposal));
      await done(send(draft.id, draft.revision));
      expect(await send(proposal.id, 1, operationId)).toMatchObject({
        ok: true,
        replayed: true,
        value: { linkId: first.linkId, rawToken: null, proposal: { currentVersion: 2 } },
      });
    });

    it('never stores or audits the token', async () => {
      const { rawToken, linkId } = await addSent();
      const again = await done(reissueReviewLink(linkId, state.actor, op()));
      await decide(again.rawToken!, 'setuju');
      const tables = await state.sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
      const rows = await Promise.all(
        tables.map(({ tablename }) => state.sql`SELECT to_jsonb(t) AS row FROM ${state.sql(tablename)} t`),
      );
      const everything = JSON.stringify(rows);
      expect(everything).toContain(linkId);
      for (const token of [rawToken, again.rawToken!]) expect(everything).not.toContain(token);
    });

    it('keeps the number for the next version and leaves the first one as it was', async () => {
      const { proposal } = await addSent();
      const [before] = await versionsOf(proposal.id);
      const draft = await done(edit(proposal, 'Website baru'));
      const again = await done(send(draft.id, draft.revision));
      expect(again.proposal).toMatchObject({ number: proposal.number, currentVersion: 2, status: 'terkirim' });
      const versions = await versionsOf(proposal.id);
      expect(versions[0]).toEqual(before);
      expect(versions[1]).toMatchObject({ versionNo: 2, contentJson: { title: 'Website baru' } });
      const second = await done(send((await addDraft()).proposal.id, 1));
      expect(second.proposal.number).toBe(`PRO-${year}-0002`);
    });

    it('names every problem by its place, and sends nothing', async () => {
      const draft = readyDraft({ headings: [], scope: [] });
      draft.installments.push({ id: crypto.randomUUID(), label: 'Kosong', amount: 0, milestoneId: null, dueOn: null });
      const { proposal, lead } = await addDraft({ draft, validUntil: shiftDate(today, { days: -1 }) });
      const result = await send(proposal.id, 1);
      expect(result).toEqual(refused('proposal_incomplete'));
      expect(Object.keys((result as { issues: object }).issues)).toEqual([
        'scope',
        'installments.2.amount',
        'validUntil',
      ]);
      expect(await proposalNow(proposal.id)).toEqual(proposal);
      expect((await getLead(lead.id))!.stage).toBe('baru');
      for (const table of [proposalVersions, reviewLinks, documentCounters]) expect(await db().$count(table)).toBe(0);
    });

    it('names what is wrong with a stored draft that the rules of today refuse', async () => {
      const { proposal } = await addDraft();
      const old = { ...proposal.draftJson, title: '', discount: 5, monthly: { startsOn: null, months: 0, issueDay: 1 } };
      await db().update(proposals).set({ draftJson: old }).where(eq(proposals.id, proposal.id));
      const result = await send(proposal.id, 1);
      expect(result).toEqual(refused('proposal_incomplete'));
      const { issues } = result as { issues: Record<string, string> };
      expect(Object.keys(issues).sort()).toEqual(['discount', 'monthly.months', 'title']);
      for (const message of Object.values(issues)) expect(message.length).toBeGreaterThan(10);
      expect((await proposalNow(proposal.id)).status).toBe('draft');
      expect(await db().$count(proposalVersions)).toBe(0);
    });

    it('reads a proposal from before there were headings, and sends it with the names of its units', async () => {
      const { proposal } = await addDraft();
      const { headings, scope, ...rest } = proposal.draftJson;
      const old = { ...rest, scope: scope.map(({ id, text }) => ({ id, unit: 'creative', text })) };
      await db().execute(sql`update proposals set draft_json = ${JSON.stringify(old)}::jsonb where id = ${proposal.id}`);
      const now = await proposalNow(proposal.id);
      expect(now.draftJson.headings).toMatchObject([{ title: 'Creative Unit', unit: 'creative' }]);
      expect(now.draftJson.scope.map(({ text }) => text)).toEqual(scope.map(({ text }) => text));
      expect(headings).toHaveLength(2);
      expect(await send(proposal.id, 1)).toMatchObject({ ok: true });
    });

    it('can be sent on the last day it is valid, in Jakarta', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-31T16:59:59.999Z') });
      const { proposal } = await addDraft({ validUntil: '2027-01-31' });
      expect((await done(send(proposal.id, 1))).proposal.number).toBe('PRO-2027-0001');
      const next = await addDraft({ validUntil: '2027-01-31' });
      vi.setSystemTime(new Date('2027-01-31T17:00:00.000Z'));
      expect(await send(next.proposal.id, 1)).toMatchObject({ issues: { validUntil: expect.any(String) } });
    });

    it('gives a number of the year in Jakarta', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T17:00:00Z') });
      const { proposal } = await addSent({ validUntil: '2027-01-31' });
      expect(proposal.number).toBe('PRO-2027-0001');
    });

    it('sends only a draft, at the revision that was shown', async () => {
      const { proposal } = await addDraft();
      expect(await send(proposal.id, 2)).toEqual({ ok: false, reason: 'conflict', currentRevision: 1 });
      await done(send(proposal.id, 1));
      expect(await send(proposal.id, 1)).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
      expect(await send(proposal.id, 2)).toEqual(refused('not_a_draft'));
      expect(await send(crypto.randomUUID(), 1)).toEqual({ ok: false, reason: 'not_found' });
    });

    it('leaves a closed lead alone and works without one', async () => {
      const lost = await addLead();
      await done(updateLead(lost.id, { stage: 'kalah', lostReason: 'Anggaran' }, 1, state.actor, op()));
      const won = await addLead();
      await done(updateLead(won.id, { stage: 'menang' }, 1, state.actor, op()));
      for (const lead of [lost, won]) {
        const before = await getLead(lead.id);
        await addSent({ lead });
        expect(await getLead(lead.id)).toEqual(before);
      }
      const client = await addClient();
      const alone = await done(saveProposal(input(client.id), state.actor, op()));
      expect((await done(send(alone.id, 1))).proposal.status).toBe('terkirim');
    });

    it('sends once when two people press the button at the same moment', async () => {
      const { proposal, lead } = await addDraft();
      const [first, second] = await overlap(
        lead.clientId,
        () => send(proposal.id, 1),
        () => sendProposal(proposal.id, 1, state.other, op()),
      );
      expect(first.ok).toBe(true);
      expect(second).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
      expect(await db().$count(proposalVersions)).toBe(1);
    });

    it('sends what was saved just before, or refuses', async () => {
      const { proposal, lead } = await addDraft();
      const [saved, sent] = await overlap(lead.clientId, () => edit(proposal), () => send(proposal.id, 1));
      expect(saved.ok).toBe(true);
      expect(sent).toEqual({ ok: false, reason: 'conflict', currentRevision: 2 });
    });
  });

  describe('cancelProposal', () => {
    const cancel = (id: string, revision: number) => cancelProposal(id, revision, state.actor, op());

    it('cancels a draft only', async () => {
      const { proposal } = await addDraft();
      expect(await cancel(proposal.id, 2)).toEqual({ ok: false, reason: 'conflict', currentRevision: 1 });
      expect(await done(cancel(proposal.id, 1))).toMatchObject({ status: 'dibatalkan', revision: 2 });
      expect(await cancel(proposal.id, 2)).toEqual(refused('not_a_draft'));
      expect(await send(proposal.id, 2)).toEqual(refused('not_a_draft'));
      const sent = await addSent();
      expect(await cancel(sent.proposal.id, 2)).toEqual(refused('not_a_draft'));
      expect((await getReviewByToken(sent.rawToken))!.state).toBe('aktif');
    });
  });

  describe('expireProposals', () => {
    it('marks what was valid until yesterday, once, and leaves the rest', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T03:00:00Z') });
      const late = await addSent({ validUntil: '2027-01-31' });
      const open = await addSent({ validUntil: '2027-02-01' });
      const draft = await addDraft({ validUntil: '2027-01-31' });
      const approved = await addSent({ validUntil: '2027-01-31' });
      await decide(approved.rawToken, 'setuju');
      expect(await expireProposals('2027-01-31')).toBe(0);
      expect(await expireProposals('2027-02-01')).toBe(1);
      expect(await expireProposals('2027-02-01')).toBe(0);
      expect(await proposalNow(late.proposal.id)).toMatchObject({ status: 'kedaluwarsa', revision: 3 });
      expect((await linksOf(late.proposal.id))[0]!.expiresAt).toEqual(endOfDayJakarta('2027-01-31'));
      expect((await proposalNow(open.proposal.id)).status).toBe('terkirim');
      expect((await proposalNow(draft.proposal.id)).status).toBe('draft');
      expect((await proposalNow(approved.proposal.id)).status).toBe('disetujui');
      expect((await auditOf(late.proposal.id)).at(-1)).toMatchObject({ action: 'proposal.expire', actorId: null });
    });

    it('counts each proposal once when it runs twice at the same moment', async () => {
      for (let n = 0; n < 6; n += 1) await addSent({ validUntil: today });
      const counts = await Promise.all([1, 2, 3].map(() => expireProposals(shiftDate(today, { days: 1 }))));
      expect(counts.reduce((sum, count) => sum + count, 0)).toBe(6);
      const entries = await db().select().from(businessAudit).where(eq(businessAudit.action, 'proposal.expire'));
      expect(entries).toHaveLength(6);
    });

    it('does a limited amount per run', async () => {
      for (let n = 0; n < 3; n += 1) await addSent({ validUntil: today });
      const tomorrow = shiftDate(today, { days: 1 });
      expect(await expireProposals(tomorrow, { forMs: 0 })).toBe(0);
      expect(await expireProposals(tomorrow, { limit: 2 })).toBe(2);
      expect(await expireProposals(tomorrow, { limit: 2 })).toBe(1);
    });

    it('goes on after a proposal it cannot change, and reports the failure', async () => {
      const [broken, fine] = [await addSent({ validUntil: today }), await addSent({ validUntil: today })];
      await state.sql.unsafe(`
        CREATE FUNCTION fail_one() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.id = '${broken.proposal.id}' THEN RAISE EXCEPTION 'rusak'; END IF; RETURN NEW; END $$;
        CREATE TRIGGER fail_one BEFORE UPDATE ON proposals FOR EACH ROW EXECUTE FUNCTION fail_one();`);
      await expect(expireProposals(shiftDate(today, { days: 1 }))).rejects.toThrow();
      expect((await proposalNow(fine.proposal.id)).status).toBe('kedaluwarsa');
    });

    it('skips a client that someone else holds, with all its proposals, and takes the others', async () => {
      const held = await addSent({ validUntil: today });
      const alsoHeld = await addSent({ lead: held.lead, validUntil: today });
      const free = await addSent({ validUntil: today });
      const tomorrow = shiftDate(today, { days: 1 });
      const holder = await state.sql.reserve();
      try {
        await holder`BEGIN`;
        await holder`SELECT 1 FROM clients WHERE id = ${held.lead.clientId} FOR UPDATE`;
        const startedAt = Date.now();
        expect(await expireProposals(tomorrow)).toBe(1);
        expect(Date.now() - startedAt).toBeLessThan(2_000);
      } finally {
        await holder`ROLLBACK`;
        holder.release();
      }
      expect((await proposalNow(free.proposal.id)).status).toBe('kedaluwarsa');
      for (const { proposal } of [held, alsoHeld]) expect((await proposalNow(proposal.id)).status).toBe('terkirim');
      expect(await expireProposals(tomorrow)).toBe(2);
    });

    it('loses cleanly against an edit and an approval at the same moment', async () => {
      const tomorrow = shiftDate(today, { days: 1 });
      const one = await addSent({ validUntil: today });
      const [saved, none] = await overlap(one.lead.clientId, () => edit(one.proposal), () => expireProposals(tomorrow));
      expect([saved.ok, none]).toEqual([true, 0]);
      const two = await addSent({ validUntil: today });
      const [approval, alsoNone] = await overlap(
        two.lead.clientId,
        () => decide(two.rawToken, 'setuju'),
        () => expireProposals(tomorrow),
      );
      expect([approval, alsoNone]).toEqual([stored(), 0]);
      const three = await addSent({ validUntil: today });
      const [expired, late] = await overlap(
        three.lead.clientId,
        () => expireProposals(tomorrow),
        () => decide(three.rawToken, 'setuju'),
      );
      expect([expired, late]).toEqual([1, CLOSED]);
    });
  });

  describe('listProposals and getProposal', () => {
    it('lists totals without any content of the drafts', async () => {
      const { proposal } = await addSent();
      const list = await listProposals();
      expect(list).toMatchObject({
        limitReached: false,
        items: [
          {
            id: proposal.id,
            number: proposal.number,
            title: 'Website perusahaan',
            clientName: 'PT Contoh Satu',
            status: 'terkirim',
            validUntil: until,
            currentVersion: 1,
            onceTotal: 10_000_000,
            monthlyTotal: 0,
          },
        ],
      });
      expect(JSON.stringify(list)).not.toContain('Website tayang');
      expect(Object.keys(list.items[0]!)).not.toEqual(expect.arrayContaining(['draftJson']));
      expect(Object.keys(list.items[0]!)).not.toEqual(expect.arrayContaining(['lines']));
    });

    it('filters by status, client and text, and finds nothing for a malformed id', async () => {
      const { proposal, lead } = await addSent();
      const other = await addDraft({ draft: readyDraft({ title: 'Kampanye' }) });
      const ids = async (filter: Parameters<typeof listProposals>[0]) => (await listProposals(filter)).items.map(({ id }) => id);
      expect((await ids({})).sort()).toEqual([proposal.id, other.proposal.id].sort());
      expect(await ids({ status: 'terkirim' })).toEqual([proposal.id]);
      expect(await ids({ clientId: lead.clientId })).toEqual([proposal.id]);
      expect(await ids({ q: 'kampanye' })).toEqual([other.proposal.id]);
      expect(await ids({ q: proposal.number!.toLowerCase() })).toEqual([proposal.id]);
      expect(await ids({ clientId: 'x' })).toEqual([]);
    });

    it('never tells through the search what the contact of a client is', async () => {
      const { proposal, lead } = await addSent();
      await addContact(lead.clientId, { name: 'Sari Rahasia', email: 'sari@rahasia.test', whatsappDigits: '6281398765432' });
      for (const q of ['Sari', 'sari@rahasia.test', 'rahasia', '6281398765432', '0813', '62812', '3456']) {
        expect((await listProposals({ q })).items, q).toEqual([]);
        // Where contacts are shown, they are still found.
        if (!['3456'].includes(q)) expect((await listClients({ q })).items, q).toHaveLength(1);
      }
      for (const q of ['contoh satu', 'website', proposal.number!]) expect((await listProposals({ q })).items, q).toHaveLength(1);
    });

    it('gives versions and links with their answers, and never a hash of a token', async () => {
      const { proposal, rawToken, linkId } = await addSent();
      await decide(rawToken, 'revisi');
      const draft = await done(edit(await proposalNow(proposal.id)));
      const second = await done(send(draft.id, draft.revision));
      const detail = (await getProposal(proposal.id))!;
      expect(detail).toMatchObject({
        clientName: 'PT Contoh Satu',
        proposal: { id: proposal.id, status: 'terkirim' },
        versions: [{ versionNo: 2, sentByName: 'satu', onceTotal: 10_000_000 }, { versionNo: 1 }],
        links: [
          { id: second.linkId, versionNo: 2, state: 'aktif', decisions: [] },
          {
            id: linkId,
            versionNo: 1,
            state: 'dicabut',
            revokeReason: 'diganti',
            decisions: [{ decision: 'revisi', note: 'Tolong ganti harganya', decidedByName: 'Budi Contoh' }],
          },
        ],
      });
      const [link] = await linksOf(proposal.id);
      expect(JSON.stringify(detail)).not.toContain(link!.tokenHash);
      expect(await getProposal(crypto.randomUUID())).toBeNull();
      expect(await getProposal('x')).toBeNull();
    });
  });

  describe('getSentVersion', () => {
    it('gives each version as it was sent, whatever the draft says now', async () => {
      const { proposal } = await addSent();
      const draft = await done(edit(proposal, 'Judul kedua'));
      const second = await done(send(draft.id, draft.revision));
      await done(edit(second.proposal, 'Judul yang belum dikirim'));
      expect(await getSentVersion(proposal.id, 1)).toEqual({
        snapshot: {
          number: proposal.number,
          versionNo: 1,
          clientName: 'PT Contoh Satu',
          sentOn: today,
          validUntil: until,
          content: (await versionsOf(proposal.id))[0]!.contentJson,
        },
        approval: null,
      });
      expect((await getSentVersion(proposal.id, 2))!.snapshot).toMatchObject({ versionNo: 2, content: { title: 'Judul kedua' } });
    });

    it('has the approval of the client, and no other answer', async () => {
      const approved = await addSent();
      await decide(approved.rawToken, 'setuju');
      const { decisions } = (await getProposal(approved.proposal.id))!.links[0]!;
      expect((await getSentVersion(approved.proposal.id, 1))!.approval).toEqual({
        name: 'Budi Contoh',
        decidedAt: decisions[0]!.decidedAt,
      });
      const declined = await addSent();
      await decide(declined.rawToken, 'tolak');
      expect((await getSentVersion(declined.proposal.id, 1))!.approval).toBeNull();
    });

    it('stays the same when the client is anonymized', async () => {
      const { proposal, lead, rawToken } = await addSent();
      await decide(rawToken, 'setuju');
      const before = await getSentVersion(proposal.id, 1);
      await endProjects(lead.clientId);
      await done(anonymizeClient(lead.clientId, state.actor, op()));
      expect(await getSentVersion(proposal.id, 1)).toEqual(before);
      expect(before).toMatchObject({ snapshot: { clientName: 'PT Contoh Satu' }, approval: { name: 'Budi Contoh' } });
    });

    it('finds nothing for a draft, a version that does not exist or a malformed id', async () => {
      const draft = await addDraft();
      const { proposal } = await addSent();
      expect(await getSentVersion(draft.proposal.id, 1)).toBeNull();
      expect(await getSentVersion(proposal.id, 0)).toBeNull();
      expect(await getSentVersion(proposal.id, 2)).toBeNull();
      expect(await getSentVersion('x', 1)).toBeNull();
    });
  });

  describe('anonymizeClient', () => {
    const anonymize = (clientId: string) => done(anonymizeClient(clientId, state.actor, op()));
    const decisionsOf = (linkId: string) => db().select().from(reviewDecisions).where(eq(reviewDecisions.linkId, linkId));

    it('deletes what was never sent, also when it was cancelled', async () => {
      const { proposal, lead } = await addDraft();
      const second = await addDraft({ lead });
      await done(cancelProposal(second.proposal.id, 1, state.actor, op()));
      const other = await addDraft();
      await anonymize(lead.clientId);
      expect((await db().select().from(proposals)).map(({ id }) => id)).toEqual([other.proposal.id]);
      for (const id of [proposal.id, second.proposal.id]) {
        const operations = await db().select().from(businessOperations).where(eq(businessOperations.entityId, id));
        expect(new Set(operations.map(({ inputHash }) => inputHash))).toEqual(new Set(['anonymized']));
      }
    });

    it('keeps sent versions, and puts the last one in the place of unsent changes', async () => {
      const { proposal, lead } = await addSent();
      const before = await versionsOf(proposal.id);
      await done(edit(proposal, 'Judul rahasia'));
      await anonymize(lead.clientId);
      expect(await versionsOf(proposal.id)).toEqual(before);
      expect(await proposalNow(proposal.id)).toMatchObject({
        title: 'Website perusahaan',
        draftJson: before[0]!.contentJson,
        number: proposal.number,
      });
      expect(await listProposals()).toEqual({ items: [], limitReached: false });
    });

    it('closes every link of the client, whatever its kind, and empties those that are not proposals', async () => {
      const { lead, rawToken, linkId, proposal } = await addSent();
      const report = await addReportLink(lead.clientId);
      await db()
        .insert(reviewDecisions)
        .values({ linkId: report.linkId, decision: 'setuju', note: 'Rahasia', payloadJson: { quote: 'Rahasia' }, decidedByName: 'Rahasia', decidedAt: new Date() });
      const others = await addSent();
      const [snapshot] = await linksOf(proposal.id);
      await anonymize(lead.clientId);

      for (const token of [rawToken, report.rawToken]) {
        expect(await getReviewByToken(token)).toMatchObject({ state: 'dicabut', link: { snapshot: null }, decisions: [] });
      }
      expect(await decide(rawToken, 'setuju')).toEqual(CLOSED);
      // Not even when only the link is opened again.
      await db().update(reviewLinks).set({ revokedAt: null, revokeReason: null }).where(eq(reviewLinks.id, linkId));
      expect(await decide(rawToken, 'setuju')).toEqual(CLOSED);
      await db().update(reviewLinks).set({ revokedAt: new Date(), revokeReason: 'manual' }).where(eq(reviewLinks.id, linkId));
      expect((await linksOf(proposal.id))[0]).toMatchObject({
        snapshotJson: snapshot!.snapshotJson,
        snapshotHash: snapshot!.snapshotHash,
        revokedAt: expect.any(Date),
      });
      const [emptied] = await db().select().from(reviewLinks).where(eq(reviewLinks.id, report.linkId));
      expect(emptied).toMatchObject({ snapshotJson: {}, snapshotHash: contentHash({}) });
      expect(await decisionsOf(report.linkId)).toMatchObject([{ note: null, payloadJson: null, decidedByName: 'Deleted' }]);
      const operations = await db().select().from(businessOperations).where(eq(businessOperations.entityId, linkId));
      expect(operations.map(({ kind, inputHash }) => [kind, inputHash])).toEqual([['proposal.send', 'anonymized']]);
      expect(await reissueReviewLink(linkId, state.actor, op())).toEqual(refused('client_anonymized'));
      expect((await getReviewByToken(others.rawToken))!.state).toBe('aktif');
    });

    it('forgets who answered, except for a proposal that was approved', async () => {
      const { proposal, lead, rawToken, linkId } = await addSent();
      await decide(rawToken, 'revisi');
      const draft = await done(edit(await proposalNow(proposal.id)));
      const second = await done(send(draft.id, draft.revision));
      await decide(second.rawToken!, 'setuju', { note: 'Lanjut' });
      const rejected = await addSent({ lead });
      await decide(rejected.rawToken, 'tolak');
      await endProjects(lead.clientId);
      await anonymize(lead.clientId);

      expect(await decisionsOf(linkId)).toMatchObject([{ decidedByName: 'Budi Contoh', note: 'Tolong ganti harganya' }]);
      expect(await decisionsOf(second.linkId)).toMatchObject([{ decidedByName: 'Budi Contoh', note: 'Lanjut' }]);
      expect(await decisionsOf(rejected.linkId)).toMatchObject([{ decision: 'tolak', decidedByName: 'Deleted', note: null }]);
      expect((await proposalNow(proposal.id)).status).toBe('disetujui');
    });

    it('refuses every later change, but an open proposal still expires', async () => {
      const { proposal, lead } = await addSent({ validUntil: today });
      const draft = await addSent({ lead, validUntil: today });
      await done(edit(draft.proposal));
      await anonymize(lead.clientId);
      const [sent, unsent] = [await proposalNow(proposal.id), await proposalNow(draft.proposal.id)];
      const attempts = [
        edit(sent),
        send(unsent.id, unsent.revision),
        cancelProposal(unsent.id, unsent.revision, state.actor, op()),
        saveProposal(input(lead.clientId), state.actor, op()),
      ];
      for (const attempt of attempts) expect(await attempt).toEqual(refused('client_anonymized'));
      // Otherwise it would come back in every daily run.
      expect(await expireProposals(shiftDate(today, { days: 1 }))).toBe(1);
      expect(await proposalNow(unsent.id)).toEqual(unsent);
    });

    it('takes or refuses an approval at the same moment as a whole', async () => {
      const run = async (approveFirst: boolean) => {
        const { proposal, lead, rawToken, linkId } = await addSent();
        const approve = () => decide(rawToken, 'setuju');
        const clear = () => anonymizeClient(lead.clientId, state.actor, op());
        const results = await overlap<unknown[]>(lead.clientId, ...(approveFirst ? [approve, clear] : [clear, approve]));
        return { results, status: (await proposalNow(proposal.id)).status, decisions: await decisionsOf(linkId) };
      };
      expect(await run(true)).toMatchObject({
        // The approval has made a project, so there is work now.
        results: [stored(), refused('has_active_work')],
        status: 'disetujui',
        decisions: [{ decidedByName: 'Budi Contoh' }],
      });
      expect(await run(false)).toMatchObject({ results: [{ ok: true }, CLOSED], status: 'terkirim', decisions: [] });
    });
  });

  it('keeps a client with an approved proposal a client, also without a won lead', async () => {
    const client = await addClient();
    const { id } = await done(saveProposal(input(client.id), state.actor, op()));
    const { rawToken } = await done(send(id, 1));
    await decide(rawToken!, 'setuju');
    expect((await getClient(client.id))!.client).toMatchObject({ stage: 'klien', enteredAsClient: false });
    await db().update(clients).set({ stage: 'arsip', lastActivityOn: '2025-01-01' }).where(eq(clients.id, client.id));
    expect((await listClients({ inactiveSince: '2026-01-01' })).items).toEqual([]);
    await db().update(clients).set({ stage: 'klien' }).where(eq(clients.id, client.id));
    const lead = await addLead({ clientId: client.id });
    await done(updateLead(lead.id, { stage: 'menang' }, 1, state.actor, op()));
    await done(updateLead(lead.id, { stage: 'dihubungi' }, 2, state.actor, op()));
    expect((await getClient(client.id))!.client.stage).toBe('klien');
  });

  it('reads the same content from jsonb as canonical text', async () => {
    const { proposal } = await addDraft();
    const [row] = await db().select().from(proposals).where(and(eq(proposals.id, proposal.id)));
    const draft: ProposalDraft = row!.draftJson;
    expect(canonicalJson(draft)).toBe(canonicalJson(JSON.parse(JSON.stringify(draft))));
  });
});
