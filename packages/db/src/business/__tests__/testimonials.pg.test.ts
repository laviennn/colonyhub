import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  anonymizeClient,
  cancelProject,
  flushPublicSync,
  getPostgresDb,
  getPublicContentOfClient,
  getReviewByToken,
  getTestimonial,
  listPublishedTestimonials,
  publicSyncJobs,
  publishTestimonial,
  requestTestimonial,
  reviewLinks,
  submitReviewDecisions,
  testimonials,
  withdrawTestimonial,
} from '../../index';
import { databaseUrl, done, op, refused } from './client-fixtures';
import { useShowcaseDatabase } from './showcase-fixtures';

const QUOTE = 'Kutipan contoh dari pengujian, bukan dari klien sungguhan.';

describe.skipIf(!databaseUrl)('testimonials', () => {
  const { state, addProject, addPublished } = useShowcaseDatabase();
  const db = () => getPostgresDb();
  const now = async (id: string) => (await getTestimonial(id))!.testimonial;
  const ask = async (project: { id: string; clientId: string }) =>
    done(requestTestimonial({ clientId: project.clientId, clientProjectId: project.id, units: ['creative'] }, state.actor, op()));
  const answer = (rawToken: string, change: object = {}, decision: 'setuju' | 'tolak' = 'setuju') =>
    submitReviewDecisions({
      rawToken,
      name: 'Budi Contoh',
      decisions: [
        {
          itemRef: 'utama',
          decision,
          note: decision === 'tolak' ? 'Belum' : null,
          payload: decision === 'tolak' ? null : { quote: QUOTE, personName: 'Budi Contoh', personRole: 'Direktur', consent: true, ...change },
        },
      ],
    });
  const publish = async (id: string, translation: string | null = null) =>
    publishTestimonial(id, { translation }, (await now(id)).revision, state.actor, op());
  async function addPublishedQuote(project: { id: string; clientId: string }, translation: string | null = null) {
    const { testimonialId, rawToken } = await ask(project);
    await answer(rawToken!);
    await done(publish(testimonialId, translation));
    return { testimonialId, rawToken: rawToken! };
  }
  const reasons = async () => (await db().select().from(publicSyncJobs)).map(({ reason }) => reason);

  it('only takes a quote from the client, of the right length and with consent', async () => {
    const { testimonialId, rawToken } = await ask(await addProject());
    expect(await publish(testimonialId)).toEqual(refused('testimonial_not_received'));
    for (const wrong of [{ consent: false }, { consent: undefined }, { quote: 'Pendek' }, { quote: 'a'.repeat(601) }, { personName: ' ' }]) {
      expect(await answer(rawToken!, wrong)).toMatchObject({ ok: false, reason: 'invalid' });
    }
    expect(await now(testimonialId)).toMatchObject({ status: 'diminta', quote: null, consentAt: null });
    await answer(rawToken!);
    expect(await now(testimonialId)).toMatchObject({ status: 'diterima', quote: QUOTE, personRole: 'Direktur', consentAt: expect.any(Date) });
    expect(await listPublishedTestimonials({ locale: 'id' })).toEqual([]);
    await done(publish(testimonialId, 'An example quote.'));
    expect(await reasons()).toEqual(['testimoni']);
    expect(await listPublishedTestimonials({ locale: 'en', unit: 'creative' })).toEqual([
      { id: testimonialId, locale: 'id', quote: QUOTE, translation: 'An example quote.', personName: 'Budi Contoh', personRole: 'Direktur' },
    ]);
    expect(await listPublishedTestimonials({ locale: 'id' })).toMatchObject([{ translation: null }]);
    expect(await listPublishedTestimonials({ locale: 'id', unit: 'growth' })).toEqual([]);
  });

  it('never publishes without consent, also not when it is stored by hand', async () => {
    const { testimonialId } = await ask(await addProject());
    const byHand = { quote: QUOTE, personName: 'Budi Contoh', status: 'terbit' as const };
    await expect(db().update(testimonials).set(byHand).where(eq(testimonials.id, testimonialId))).rejects.toThrow();
  });

  it('is off the site at once when it is withdrawn, and stays off', async () => {
    const { testimonialId, rawToken } = await addPublishedQuote(await addProject());
    await flushPublicSync(async () => ({ ok: true }));
    await done(withdrawTestimonial(testimonialId, 'Diminta klien', state.actor, op()));
    expect(await listPublishedTestimonials({ locale: 'id' })).toEqual([]);
    expect((await getReviewByToken(rawToken))!.state).toBe('dicabut');
    expect(await flushPublicSync(async () => ({ ok: true }))).toMatchObject({ sent: 1 });
    expect(await publish(testimonialId)).toEqual(refused('testimonial_withdrawn'));
    expect(await withdrawTestimonial(testimonialId, 'Lagi', state.actor, op())).toEqual(refused('testimonial_withdrawn'));
  });

  it('ends when the client declines', async () => {
    const { testimonialId, rawToken } = await ask(await addProject());
    await answer(rawToken!, {}, 'tolak');
    expect(await now(testimonialId)).toMatchObject({ status: 'ditarik', quote: null });
  });

  it('is not shown with work whose client wants to stay unnamed', async () => {
    const named = await addPublished();
    const masked = await addPublished({ showClientName: false });
    await addPublishedQuote(named.project);
    await addPublishedQuote(masked.project);
    expect(await listPublishedTestimonials({ locale: 'id', workSlug: named.work.slug })).toHaveLength(1);
    expect(await listPublishedTestimonials({ locale: 'id', workSlug: masked.work.slug })).toEqual([]);
  });

  it('refuses a project of another client', async () => {
    const [mine, other] = [await addProject(), await addProject()];
    const wrong = { clientId: mine.clientId, clientProjectId: other.id, units: ['creative' as const] };
    expect(await requestTestimonial(wrong, state.actor, op())).toEqual(refused('project_not_found'));
  });

  it('goes completely when the client is anonymized', async () => {
    const { project } = await addPublished();
    const { testimonialId } = await addPublishedQuote(project);
    expect(await getPublicContentOfClient(project.clientId)).toEqual({
      works: [{ title: 'Situs baru', isPublished: true }],
      testimonials: [{ personName: 'Budi Contoh', isPublished: true }],
      reports: 0,
    });
    const reason = { reason: 'x', confirmOpenItems: { deliverables: 0, milestones: 0 } };
    await done(cancelProject(project.id, reason, project.revision, state.actor, op()));
    await done(anonymizeClient(project.clientId, state.actor, op()));
    expect(await listPublishedTestimonials({ locale: 'id' })).toEqual([]);
    expect(await now(testimonialId)).toMatchObject({ status: 'ditarik', quote: null, personName: null, personRole: null, consentAt: null });
    const links = await db().select().from(reviewLinks).where(eq(reviewLinks.targetId, testimonialId));
    expect(links).toMatchObject([{ snapshotJson: {} }]);
    expect(await requestTestimonial({ clientId: project.clientId, clientProjectId: null, units: ['creative'] }, state.actor, op())).toMatchObject({ ok: false });
  });
});
