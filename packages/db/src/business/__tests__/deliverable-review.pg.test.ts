import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endOfDayJakarta, shiftDate, todayJakarta } from '@colonyhub/content/business';
import {
  businessAudit,
  cancelProject,
  createProject,
  getPostgresDb,
  getProject,
  getReviewByToken,
  projectDeliverables,
  projectReviewPoints,
  reissueReviewLink,
  reopenProject,
  requestDeliverableReview,
  reviewLinks,
  revokeReviewLink,
  saveDeliverable,
  saveReviewPoint,
  type DeliverableRecord,
  type ProjectRecord,
} from '../../index';
import { databaseUrl, done, op, refused } from './client-fixtures';
import { answered, closeAnyway, CLOSED, decide, stored, useProposalDatabase } from './proposal-fixtures';

const URL = 'https://contoh.test/hasil';

describe.skipIf(!databaseUrl)('approval of deliverables', () => {
  const { state, addClient, overlap } = useProposalDatabase();
  const db = () => getPostgresDb();
  afterEach(() => {
    vi.useRealTimers();
  });

  const now = async (id: string) =>
    (await db().select().from(projectDeliverables).where(eq(projectDeliverables.id, id)))[0]!;
  const linkRow = async (id: string) => (await db().select().from(reviewLinks).where(eq(reviewLinks.id, id)))[0]!;
  const addProject = async () =>
    done(
      createProject(
        { clientId: (await addClient()).id, name: 'Website baru', model: 'seed', units: ['creative'], startOn: '2027-01-08' },
        state.actor,
        op(),
      ),
    );
  const addItem = (projectId: string, linkUrl: string | null = URL) =>
    done(saveDeliverable({ projectId, unit: 'creative', title: 'Logo', status: 'dikerjakan', linkUrl }, state.actor, op()));
  const request = (item: DeliverableRecord, reviewPointId: string | null = null, operationId = op()) =>
    requestDeliverableReview({ deliverableId: item.id, reviewPointId, expectedRevision: item.revision }, state.actor, operationId);
  const save = (item: DeliverableRecord, more: Partial<Parameters<typeof saveDeliverable>[0]>) =>
    saveDeliverable(
      { projectId: item.projectId, id: item.id, expectedRevision: item.revision, unit: 'creative', title: item.title, ...more },
      state.actor,
      op(),
    );

  async function addAsked() {
    const project = await addProject();
    const asked = await addItem(project.id);
    const { linkId, rawToken } = await done(request(asked));
    return { project, item: await now(asked.id), linkId, rawToken: rawToken! };
  }

  it('makes a link of 14 days with only what the client may read, and gives the token once', async () => {
    const project = await addProject();
    const item = await addItem(project.id);
    const operationId = op();
    const first = await done(request(item, null, operationId));
    expect(await now(item.id)).toMatchObject({ status: 'review', revision: 2 });
    const lastDay = shiftDate(todayJakarta(), { days: 14 });
    expect(await linkRow(first.linkId)).toMatchObject({
      kind: 'deliverable',
      targetId: item.id,
      expiresAt: endOfDayJakarta(lastDay),
      snapshotJson: { clientName: 'PT Contoh Satu', projectName: 'Website baru', title: 'Logo', linkUrl: URL, sentOn: todayJakarta() },
    });
    expect(await getReviewByToken(first.rawToken!)).toMatchObject({ state: 'aktif', link: { kind: 'deliverable' } });
    expect(await done(request(item, null, operationId))).toEqual({ linkId: first.linkId, rawToken: null });
    expect((await getProject(project.id))!.deliverables.items[0]!.links).toMatchObject([{ id: first.linkId, state: 'aktif', decisions: [] }]);
  });

  it('needs a link to the result, work that is not finished or waiting, and an open project', async () => {
    const project = await addProject();
    expect(await request(await addItem(project.id, null))).toEqual(refused('result_link_required'));
    const item = await addItem(project.id);
    expect(await request({ ...item, revision: 7 })).toEqual({ ok: false, reason: 'conflict', currentRevision: 1 });
    await done(request(item));
    expect(await request(await now(item.id))).toEqual(refused('review_pending'));
    const finished = await done(save(await addItem(project.id), { status: 'selesai' }));
    expect(await request(finished)).toEqual(refused('deliverable_finished'));
    const open = await addItem(project.id);
    await done(closeAnyway(project.id, project.revision, state.actor));
    expect(await request(open)).toEqual(refused('project_closed'));
  });

  it('notes the link at the review point of the same project', async () => {
    const [project, other] = [await addProject(), await addProject()];
    const point = (projectId: string) =>
      done(saveReviewPoint({ projectId, title: 'Tinjau', plannedOn: '2027-01-20' }, state.actor, op()));
    const [own, foreign] = [await point(project.id), await point(other.id)];
    const item = await addItem(project.id);
    expect(await request(item, foreign.id)).toEqual(refused('review_point_not_found'));
    expect(await now(item.id)).toEqual(item);
    const { linkId } = await done(request(item, own.id));
    const [row] = await db().select().from(projectReviewPoints).where(eq(projectReviewPoints.id, own.id));
    expect(row).toMatchObject({ reviewLinkId: linkId, revision: 2 });
  });

  it('is finished when the client approves', async () => {
    const { item, rawToken } = await addAsked();
    expect(await decide(rawToken, 'setuju')).toEqual(stored());
    expect(await now(item.id)).toMatchObject({ status: 'selesai', clientNote: null, revision: 3 });
    expect(await getReviewByToken(rawToken)).toMatchObject({ state: 'diputuskan', link: { snapshot: { title: 'Logo' } } });
    const actions = (await db().select().from(businessAudit).where(eq(businessAudit.actorLabel, 'klien'))).map(({ action }) => action);
    expect(actions.sort()).toEqual(['deliverable.approve', 'review_link.answer']);
  });

  it('goes back to work with the note when the client asks for a revision, and cannot be declined', async () => {
    const { item, rawToken, linkId } = await addAsked();
    expect(await decide(rawToken, 'tolak')).toEqual({ ok: false, reason: 'invalid' });
    expect(await decide(rawToken, 'revisi', { payload: {} })).toEqual({ ok: false, reason: 'invalid' });
    expect(await decide(rawToken, 'revisi', { note: 'Warnanya lebih gelap' })).toEqual(stored());
    const revised = await now(item.id);
    expect(revised).toMatchObject({ status: 'dikerjakan', clientNote: 'Warnanya lebih gelap', revision: 3 });
    // The next round has a link of its own, and its approval settles the note.
    const next = await done(request(revised));
    expect(await linkRow(linkId)).toMatchObject({ revokeReason: 'diganti' });
    await decide(next.rawToken!, 'setuju');
    expect(await now(item.id)).toMatchObject({ status: 'selesai', clientNote: null });
  });

  it.each([
    ['another title', { title: 'Logo baru', status: 'review' }, 'dikerjakan'],
    ['another result', { linkUrl: 'https://contoh.test/lain' }, 'dikerjakan'],
    ['no result', { linkUrl: null, status: 'review' }, 'dikerjakan'],
    ['work again', { status: 'dikerjakan' }, 'dikerjakan'],
    ['finished by hand', { status: 'selesai' }, 'selesai'],
  ] as const)('closes the link for good: %s', async (_name, change, status) => {
    const { item, rawToken, linkId } = await addAsked();
    expect(await done(save(item, change))).toMatchObject({ status });
    expect(await linkRow(linkId)).toMatchObject({ revokedAt: expect.any(Date), revokeReason: 'diganti' });
    expect(await decide(rawToken, 'setuju')).toEqual(CLOSED);
    expect(await now(item.id)).toMatchObject({ status, clientNote: null });
    expect(await reissueReviewLink(linkId, state.actor, op())).toEqual(refused('link_replaced'));
  });

  it('keeps the link when something else changes', async () => {
    const { item, rawToken } = await addAsked();
    expect(await done(save(item, { status: 'review', linkUrl: URL, dueOn: '2027-02-01' }))).toMatchObject({ status: 'review' });
    expect(await decide(rawToken, 'setuju')).toEqual(stored());
  });

  it.each([
    ['closing', (project: ProjectRecord) => closeAnyway(project.id, project.revision, state.actor)],
    ['cancelling', (project: ProjectRecord) => cancelProject(project.id, { reason: 'Berhenti' }, project.revision, state.actor, op())],
  ])('%s the project closes the link, and what was approved stays readable', async (_name, end) => {
    const { project, item, rawToken, linkId } = await addAsked();
    const approved = await done(request(await addItem(project.id)));
    await decide(approved.rawToken!, 'setuju');
    const ended = await done(end(project));
    expect(await decide(rawToken, 'setuju')).toEqual(CLOSED);
    expect(await linkRow(linkId)).toMatchObject({ revokeReason: 'diganti' });
    expect(await now(item.id)).toMatchObject({ status: 'dikerjakan' });
    expect(await getReviewByToken(approved.rawToken!)).toMatchObject({ state: 'diputuskan' });
    if (ended.status !== 'selesai') return;
    await done(reopenProject(project.id, ended.revision, state.actor, op()));
    expect(await request(await now(item.id))).toMatchObject({ ok: true });
  });

  it('gets 14 new days with a new token, also after it was closed by hand', async () => {
    const { item, rawToken, linkId } = await addAsked();
    await revokeReviewLink(linkId, 'manual', state.actor);
    expect(await decide(rawToken, 'setuju')).toEqual(CLOSED);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 30 * 24 * 60 * 60 * 1000 });
    const again = await done(reissueReviewLink(linkId, state.actor, op()));
    expect((await linkRow(linkId)).expiresAt).toEqual(endOfDayJakarta(shiftDate(todayJakarta(), { days: 14 })));
    expect(await decide(again.rawToken!, 'setuju')).toEqual(stored());
    expect(await now(item.id)).toMatchObject({ status: 'selesai' });
  });

  it('an edit and an answer at the same moment: whoever comes first counts', async () => {
    const one = await addAsked();
    const [answer, edit] = await overlap(
      one.project.clientId,
      () => decide(one.rawToken, 'setuju'),
      () => save(one.item, { title: 'Lain' }),
    );
    expect([answer, edit]).toEqual([stored(), { ok: false, reason: 'conflict', currentRevision: 3 }]);
    const two = await addAsked();
    const [saved, late] = await overlap(
      two.project.clientId,
      () => save(two.item, { title: 'Lain' }),
      () => decide(two.rawToken, 'setuju'),
    );
    expect([saved.ok, late]).toEqual([true, CLOSED]);
    expect(await now(two.item.id)).toMatchObject({ status: 'dikerjakan', title: 'Lain' });
    const three = await addAsked();
    const twice = () => decide(three.rawToken, 'setuju');
    expect(await overlap(three.project.clientId, twice, twice)).toEqual([stored(), answered('diulang')]);
  });
});
