import { drizzle } from 'drizzle-orm/postgres-js';
import { eq } from 'drizzle-orm';
import postgres from 'postgres';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { shiftDate, todayJakarta, type ProposalSnapshot } from '@colonyhub/content/business';
import {
  anonymizeClient,
  businessAudit,
  cancelProposal,
  clientProjects,
  clients,
  completeMilestone,
  createProject,
  expireProposals,
  projectDeliverables,
  projectMilestones,
  proposals,
  proposalVersions,
  reissueReviewLink,
  removeDeliverable,
  removeMilestone,
  removeProjectLink,
  removeReviewPoint,
  reopenMilestone,
  reopenProject,
  reviewDecisions,
  reviewLinks,
  revokeReviewLink,
  saveDeliverable,
  saveMilestone,
  saveProjectLink,
  saveReviewPoint,
  sendProposal,
  updateLead,
  updateProject,
} from '../../index';
import * as schema from '../../schema';
import { contentHash } from '../canonical-json';
import { databaseUrl, done, op } from './client-fixtures';
import { CLOSED, closeAnyway, decide, stored, useProposalDatabase, type SentProposal } from './proposal-fixtures';

const CONNECTIONS = 20;

/** The app itself has five connections; with twenty, many more of these changes really overlap. */
const pool = vi.hoisted(() => ({ db: undefined as unknown, end: async () => {} }));
vi.mock('../../client', async (original) => ({
  ...(await original<object>()),
  getPostgresDb: () => {
    if (!pool.db) {
      const client = postgres(process.env.DATABASE_URL!, { max: CONNECTIONS, onnotice: () => {} });
      pool.db = drizzle(client, { schema });
      pool.end = () => client.end();
    }
    return pool.db;
  },
}));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Fails the test with the first error, such as a deadlock, instead of with a missing result. */
async function settle<T>(work: Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(work);
  const errors = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
  if (errors.length > 0) throw new Error(`${errors.length} of ${work.length} failed, the first with: ${errors[0]}`);
  return results.map((result) => (result as PromiseFulfilledResult<T>).value);
}

describe.skipIf(!databaseUrl)('client answers next to everything else', () => {
  const { state, addLead, addSent, edit, proposalNow, endProjects, overlap } = useProposalDatabase();
  const db = () => pool.db as ReturnType<typeof drizzle<typeof schema>>;
  afterAll(() => pool.end());

  async function addMany(clients: number, perClient: number, validUntil?: string): Promise<SentProposal[]> {
    const sent: SentProposal[] = [];
    for (let n = 0; n < clients; n += 1) {
      const { clientId } = await addLead();
      for (let m = 0; m < perClient; m += 1) sent.push(await addSent({ lead: await addLead({ clientId }), validUntil }));
    }
    return sent;
  }

  /**
   * Every approved proposal has one approval, and the link it came through showed exactly the content of
   * the current version. It has one project, which bills exactly what it costs. No other proposal has an
   * approval or a project.
   */
  async function expectApprovedIsSent() {
    const approvals = await db()
      .select({ link: reviewLinks })
      .from(reviewDecisions)
      .innerJoin(reviewLinks, eq(reviewLinks.id, reviewDecisions.linkId))
      .where(eq(reviewDecisions.decision, 'setuju'));
    const approved = await db().select().from(proposals).where(eq(proposals.status, 'disetujui'));
    expect(approvals.map(({ link }) => link.targetId).sort()).toEqual(approved.map(({ id }) => id).sort());
    const versions = await db().select().from(proposalVersions);
    const projects = await db().select().from(clientProjects);
    const milestones = await db().select().from(projectMilestones);
    for (const { link } of approvals) {
      const proposal = approved.find(({ id }) => id === link.targetId)!;
      const { versionNo, content } = link.snapshotJson as ProposalSnapshot;
      expect(versionNo).toBe(proposal.currentVersion);
      const version = versions.find((row) => row.proposalId === proposal.id && row.versionNo === versionNo)!;
      expect(contentHash(content)).toBe(version.contentHash);
      expect(contentHash(proposal.draftJson)).toBe(version.contentHash);
      const project = projects.find(({ proposalVersionId }) => proposalVersionId === version.id)!;
      expect(project.clientId).toBe(proposal.clientId);
      const billed = milestones.filter(({ projectId }) => projectId === project.id).map(({ amount }) => amount ?? 0);
      expect(billed.reduce((sum, amount) => sum + amount, 0)).toBe(version.onceTotal);
    }
    expect(projects.filter(({ proposalVersionId }) => proposalVersionId !== null)).toHaveLength(approved.length);
    return approved.length;
  }

  it('50 answers and 50 edits at once: one of each pair wins, and nothing deadlocks', { timeout: 60_000 }, async () => {
    // Two of each client in every wave, so changes also meet on one client.
    const byClient = await addMany(5, 10);
    const sent = byClient.map((_, n) => byClient[(n % 5) * 10 + Math.floor(n / 5)]!);
    let [busy, waiting] = [0, 0];
    const watch = setInterval(async () => {
      const [row] = await state.sql`
        SELECT count(*)::int AS busy, count(*) FILTER (WHERE wait_event_type = 'Lock')::int AS waiting
        FROM pg_stat_activity WHERE datname = current_database() AND state <> 'idle'`;
      busy = Math.max(busy, row!.busy);
      waiting = Math.max(waiting, row!.waiting);
    }, 2);
    const results: [Awaited<ReturnType<typeof decide>>, Awaited<ReturnType<typeof edit>>][] = [];
    try {
      // Ten pairs at a time, so that every change has a connection of its own and none waits for one.
      for (let first = 0; first < sent.length; first += CONNECTIONS / 2) {
        results.push(
          ...(await settle(
            sent.slice(first, first + CONNECTIONS / 2).map(async ({ rawToken, proposal }, n) => {
              // They take turns to go first by a few milliseconds, or the same one would always win.
              const [answerAfter, editAfter] = n % 2 === 0 ? [0, 1] : [3, 0];
              const answering = sleep(answerAfter).then(() => decide(rawToken, 'setuju'));
              const editing = sleep(editAfter).then(() => edit(proposal));
              return settle<unknown>([answering, editing]) as Promise<(typeof results)[number]>;
            }),
          )),
        );
      }
    } finally {
      clearInterval(watch);
    }

    let approvals = 0;
    for (const [n, [approval, saved]] of results.entries()) {
      const { status, title } = await proposalNow(sent[n]!.proposal.id);
      if (saved.ok) {
        expect([approval, status, title]).toEqual([CLOSED, 'draft', 'Judul baru']);
      } else {
        approvals += 1;
        expect([approval, status, title]).toEqual([stored(), 'disetujui', 'Website perusahaan']);
        expect(saved).toEqual({ ok: false, reason: 'conflict', currentRevision: 3 });
      }
    }
    // They really overlapped and waited for each other, and neither side always came first.
    expect(busy).toBeGreaterThan(5);
    expect(waiting).toBeGreaterThan(1);
    expect(approvals).toBeGreaterThan(0);
    expect(approvals).toBeLessThan(50);
    expect(await expectApprovedIsSent()).toBe(approvals);
  });

  it('neither order of an edit and an answer on one client deadlocks', async () => {
    for (let n = 0; n < 2; n += 1) {
      const { rawToken, proposal, lead } = await addSent();
      const changes = [() => edit(proposal), () => decide(rawToken, 'setuju')];
      const results = await overlap<unknown[]>(lead.clientId, ...(n === 0 ? changes : changes.reverse()));
      expect(results[1]).toMatchObject({ ok: false });
    }
  });

  it('every change at once, on the same clients: no deadlock and no approval of something else', { timeout: 60_000 }, async () => {
    const today = todayJakarta();
    const sent = await addMany(4, 5, today);
    const { actor } = state;
    await settle([
      ...sent.flatMap(({ rawToken, proposal, linkId, lead }, n): Promise<unknown>[] => [
        ...(n % 4 === 0 ? [expireProposals(shiftDate(today, { days: 1 }))] : []),
        decide(rawToken, n % 3 === 0 ? 'revisi' : 'setuju'),
        reissueReviewLink(linkId, actor, op()),
        edit(proposal).then((saved) =>
          saved.ok
            ? Promise.all([
                sendProposal(proposal.id, saved.value.revision, actor, op()),
                cancelProposal(proposal.id, saved.value.revision, actor, op()),
              ])
            : null,
        ),
        revokeReviewLink(linkId, 'manual', actor),
        updateLead(lead.id, { stage: 'menang' }, lead.revision + 1, actor, op()),
      ]),
      anonymizeClient(sent[0]!.lead.clientId, actor, op()),
    ]);
    await expectApprovedIsSent();
    const { clientId } = sent[0]!.lead;
    await endProjects(clientId);
    expect((await done(anonymizeClient(clientId, actor, op()))).clientId).toBe(clientId);
  });

  it('approvals, edits, project changes and anonymizing at once: one project per approval', { timeout: 60_000 }, async () => {
    const sent = await addMany(5, 4);
    const { actor } = state;
    const clientIds = [...new Set(sent.map(({ lead }) => lead.clientId))];
    const running = await Promise.all(
      clientIds.map(async (clientId) => {
        const input = { clientId, name: 'Berjalan', model: 'seed' as const, units: ['creative' as const], startOn: '2027-01-08' };
        const project = await done(createProject(input, actor, op()));
        const work = { projectId: project.id, unit: 'creative' as const, title: 'Logo', status: 'selesai' as const };
        await done(saveDeliverable(work, actor, op()));
        const step = () => saveMilestone({ projectId: project.id, title: 'Tayang', amount: 5 }, { canSeeMoney: true }, actor, op());
        const milestone = await done(step());
        const extra = await done(saveDeliverable({ ...work, title: 'Keliru' }, actor, op()));
        const point = await done(saveReviewPoint({ projectId: project.id, title: 'Tinjau', plannedOn: '2027-01-20' }, actor, op()));
        const link = await done(saveProjectLink({ projectId: project.id, label: 'Figma', url: 'https://contoh.test' }, actor, op()));
        const target = ({ id }: { id: string }) => ({ projectId: project.id, id, expectedRevision: 1 });
        const removals = [
          () => removeDeliverable(target(extra), actor, op()),
          () => removeReviewPoint(target(point), actor, op()),
          () => removeProjectLink(target(link), actor, op()),
        ];
        return { clientId, project, milestone, work, removals, target };
      }),
    );
    await settle([
      // Every approval twice, four on every client, and an edit next to every other one.
      ...sent.flatMap(({ rawToken, proposal }, n): Promise<unknown>[] => [
        decide(rawToken, 'setuju'),
        decide(rawToken, 'setuju'),
        ...(n % 2 === 0 ? [sleep(5).then(() => edit(proposal))] : []),
      ]),
      // They come at another moment for every client: before, between and after its approvals. The last
      // one keeps its project, so it cannot be anonymized and its approvals must go through.
      ...running.flatMap(({ clientId, project, milestone, work, removals, target }, n): Promise<unknown>[] => [
        updateProject(project.id, { stage: 'create' }, 1, actor, op()),
        saveDeliverable({ ...work, title: 'Panduan' }, actor, op()),
        // Finished and opened again, while someone else removes it.
        completeMilestone(target(milestone), actor, op()).then((finished) =>
          finished.ok ? reopenMilestone({ ...target(milestone), expectedRevision: finished.value.revision }, actor, op()) : null,
        ),
        removeMilestone(target(milestone), actor, op()),
        // Twice at once, so one of the two finds nothing.
        ...removals.flatMap((remove) => [remove(), remove()]),
        ...(n < running.length - 1
          ? [
              // Closed and opened again around the moment the client is anonymized.
              sleep(n * 20)
                .then(() => closeAnyway(project.id, 1, actor))
                .then((ended) => (ended.ok ? reopenProject(project.id, ended.value.revision, actor, op()) : null)),
            ]
          : []),
        sleep(n * 20 + 5).then(() => anonymizeClient(clientId, actor, op())),
        sleep(n * 20 + 15).then(() => anonymizeClient(clientId, actor, op())),
      ]),
    ]);
    expect(await expectApprovedIsSent()).toBeGreaterThanOrEqual(2);

    // Every removal happened once, unless the client or the project was closed to it before.
    const left = (await db().select().from(projectDeliverables)).filter(({ title }) => title === 'Keliru');
    const removed = (await db().select().from(businessAudit)).filter(({ action }) => action === 'deliverable.remove');
    expect(left.length + removed.length).toBeLessThanOrEqual(running.length);
    expect(removed.length).toBeGreaterThan(0);

    // Whoever was anonymized has no work left that nobody can see any more.
    const isOpen = ({ status }: { status: string }) => status === 'berjalan' || status === 'jeda';
    const projects = await db().select().from(clientProjects);
    for (const client of await db().select().from(clients)) {
      const its = projects.filter(({ clientId }) => clientId === client.id);
      if (client.anonymizedAt) expect(its.filter(isOpen)).toEqual([]);
      else await endProjects(client.id);
      await done(anonymizeClient(client.id, actor, op()));
    }
    expect(new Set((await db().select().from(clientProjects)).map(({ name }) => name))).toEqual(new Set(['Proyek terhapus']));
  });
});
