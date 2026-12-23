import { and, desc, eq, exists, inArray, isNotNull, sql } from 'drizzle-orm';
import {
  endOfDayJakarta,
  MAIN_ITEM,
  shiftDate,
  testimonialSubmissionSchema,
  todayJakarta,
  type PublicTestimonial,
  type TestimonialRequest,
  type TestimonialSnapshot,
  type TestimonialStatus,
  type UnitSlug,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { projects } from '../schema';
import { conflict, lockClient, lockEditableClient, NOT_FOUND, recordClientActivity } from './client-lock';
import { LIST_LIMIT, limitedList, matchesText, type LimitedList } from './lists';
import { lockProject } from './projects';
import { enqueuePublicSync } from './public-sync';
import { showcaseLinks, showcaseRefusal, withToken, type ShowcaseLink } from './reports';
import { createReviewLink, replaceReviewLinks, type ReviewKindRules } from './review-links';
import { getBusinessDb, runMutation, writeAudit, type Actor, type BusinessTx, type MutationFailure, type MutationResult } from './runtime';
import { clientProjects, clientReports, clients, testimonials } from './schema';

/*
 * Quotes of clients. Only the answer of a client writes one: nothing here takes a quote from colonyhub.
 */

const REQUEST_DAYS = 30;
const lastMoment = (now: Date) => endOfDayJakarta(shiftDate(todayJakarta(now), { days: REQUEST_DAYS }));

export type TestimonialRecord = typeof testimonials.$inferSelect;

/* ---------------------------------------------------------------- reading */

export type TestimonialListItem = Pick<TestimonialRecord, 'id' | 'status' | 'quote' | 'personName' | 'units'> & {
  clientName: string;
  projectName: string | null;
};

export async function listTestimonials(
  filter: { q?: string; status?: TestimonialStatus } = {},
): Promise<LimitedList<TestimonialListItem>> {
  const { q, status } = filter;
  return limitedList(
    await getBusinessDb()
      .select({
        id: testimonials.id,
        status: testimonials.status,
        quote: testimonials.quote,
        personName: testimonials.personName,
        units: testimonials.units,
        clientName: clients.name,
        projectName: clientProjects.name,
      })
      .from(testimonials)
      .innerJoin(clients, eq(clients.id, testimonials.clientId))
      .leftJoin(clientProjects, eq(clientProjects.id, testimonials.clientProjectId))
      .where(
        and(
          status ? eq(testimonials.status, status) : undefined,
          matchesText(q, clients.name, clientProjects.name, testimonials.personName),
        ),
      )
      .orderBy(desc(testimonials.updatedAt), testimonials.id)
      .limit(LIST_LIMIT + 1),
  );
}

export type TestimonialDetail = {
  testimonial: TestimonialRecord;
  clientName: string;
  projectName: string | null;
  links: ShowcaseLink[];
};

export async function getTestimonial(id: string): Promise<TestimonialDetail | null> {
  if (!isUuid(id)) return null;
  const [found] = await getBusinessDb()
    .select({ testimonial: testimonials, clientName: clients.name, projectName: clientProjects.name })
    .from(testimonials)
    .innerJoin(clients, eq(clients.id, testimonials.clientId))
    .leftJoin(clientProjects, eq(clientProjects.id, testimonials.clientProjectId))
    .where(eq(testimonials.id, id));
  return found ? { ...found, links: (await showcaseLinks('testimonial', [id])).get(id) ?? [] } : null;
}

/**
 * For the site, the latest first. `workSlug` gives the quotes about one piece of work, and none when the
 * client wants to stay unnamed there: who said it would tell who the client is.
 */
export async function listPublishedTestimonials({
  locale,
  unit,
  workSlug,
}: {
  locale: 'en' | 'id';
  unit?: UnitSlug;
  workSlug?: string;
}): Promise<PublicTestimonial[]> {
  const db = getBusinessDb();
  const ofWork =
    workSlug === undefined
      ? undefined
      : exists(
          db
            .select({ id: projects.id })
            .from(projects)
            .where(
              and(
                eq(projects.clientProjectId, testimonials.clientProjectId),
                eq(projects.slug, workSlug),
                eq(projects.status, 'published'),
                isNotNull(sql`${projects.bodyJson} -> 'published' ->> 'clientName'`),
              ),
            ),
        );
  const rows = await db
    .select()
    .from(testimonials)
    .where(
      and(
        eq(testimonials.status, 'terbit'),
        isNotNull(testimonials.consentAt),
        unit ? sql`${unit} = ANY(${testimonials.units})` : undefined,
        ofWork,
      ),
    )
    .orderBy(desc(testimonials.publishedAt), testimonials.id)
    .limit(6);
  return rows.map(({ id, locale: written, quote, translation, personName, personRole }) => ({
    id,
    locale: written,
    quote: quote!,
    translation: written === locale ? null : translation,
    personName: personName!,
    personRole,
  }));
}

/** What `anonymizeClient` takes away besides the data of the client, to show before someone confirms it. */
export type PublicContentOfClient = {
  works: { title: string; isPublished: boolean }[];
  testimonials: { personName: string | null; isPublished: boolean }[];
  reports: number;
};

export async function getPublicContentOfClient(clientId: string): Promise<PublicContentOfClient> {
  const db = getBusinessDb();
  const [works, quotes, reports] = await Promise.all([
    db
      .select({ title: projects.title, isPublished: sql<boolean>`${projects.status} = 'published'` })
      .from(projects)
      .innerJoin(clientProjects, eq(clientProjects.id, projects.clientProjectId))
      .where(eq(clientProjects.clientId, clientId))
      .orderBy(projects.title),
    db
      .select({ personName: testimonials.personName, isPublished: sql<boolean>`${testimonials.status} = 'terbit'` })
      .from(testimonials)
      .where(and(eq(testimonials.clientId, clientId), isNotNull(testimonials.quote)))
      .orderBy(testimonials.personName),
    db.select({ id: clientReports.id }).from(clientReports).where(eq(clientReports.clientId, clientId)),
  ]);
  return { works, testimonials: quotes, reports: reports.length };
}

/* ---------------------------------------------------------------- writing */

async function findTestimonial(tx: Pick<BusinessTx, 'select'>, id: string): Promise<TestimonialRecord | null> {
  if (!isUuid(id)) return null;
  const [testimonial] = await tx.select().from(testimonials).where(eq(testimonials.id, id));
  return testimonial ?? null;
}

async function lockTestimonial(tx: BusinessTx, id: string): Promise<TestimonialRecord | MutationFailure> {
  const found = await findTestimonial(tx, id);
  if (!found) return NOT_FOUND;
  await lockClient(tx, found.clientId);
  const [testimonial] = await tx.select().from(testimonials).where(eq(testimonials.id, found.id)).for('no key update');
  return testimonial ?? NOT_FOUND;
}

/** Asks a client for a quote. `rawToken` is in this answer only. */
export async function requestTestimonial(
  { clientId, clientProjectId, units }: TestimonialRequest,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ testimonialId: string; linkId: string; rawToken: string | null }>> {
  return withToken((keep) =>
    runMutation({
      actor,
      operationId,
      kind: 'testimonial.request',
      input: { clientId, clientProjectId, units },
      run: async (tx) => {
        const client = await lockEditableClient(tx, clientId);
        if ('ok' in client) return client;
        const locked = clientProjectId ? await lockProject(tx, clientProjectId) : null;
        if (locked && ('ok' in locked || locked.project.clientId !== client.id)) return showcaseRefusal('project_not_found');
        const project = locked && 'project' in locked ? locked.project : null;
        const now = new Date();
        const today = todayJakarta(now);
        const [created] = await tx
          .insert(testimonials)
          .values({ clientId: client.id, clientProjectId: project?.id ?? null, locale: client.locale, units })
          .returning({ id: testimonials.id });
        const snapshot: TestimonialSnapshot = { clientName: client.name, projectName: project?.name ?? null, units, sentOn: today };
        const link = await createReviewLink(tx, {
          kind: 'testimonial',
          targetId: created!.id,
          clientId: client.id,
          locale: client.locale,
          snapshot,
          expiresAt: lastMoment(now),
          actor,
        });
        keep(link.rawToken);
        await tx.update(testimonials).set({ reviewLinkId: link.linkId }).where(eq(testimonials.id, created!.id));
        await recordClientActivity(tx, client.id, today);
        await writeAudit(tx, { actor, action: 'testimonial.request', entityType: 'testimonial', entityId: created!.id });
        return { entityId: created!.id };
      },
      load: async (tx, id) => {
        const testimonial = await findTestimonial(tx, id);
        return testimonial?.reviewLinkId ? { testimonialId: id, linkId: testimonial.reviewLinkId } : null;
      },
    }),
  );
}

/** Puts a quote on the site, or changes its translation there. The quote itself stays as the client wrote it. */
export async function publishTestimonial(
  id: string,
  { translation }: { translation: string | null },
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<TestimonialRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'testimonial.publish',
    input: { id, translation, expectedRevision },
    run: async (tx) => {
      const testimonial = await lockTestimonial(tx, id);
      if ('ok' in testimonial) return testimonial;
      if (testimonial.revision !== expectedRevision) return conflict(testimonial.revision);
      if (testimonial.status === 'ditarik') return showcaseRefusal('testimonial_withdrawn');
      if (testimonial.status === 'diminta' || !testimonial.consentAt || !testimonial.quote) {
        return showcaseRefusal('testimonial_not_received');
      }
      const now = new Date();
      await tx
        .update(testimonials)
        .set({
          translation,
          status: 'terbit',
          publishedAt: testimonial.publishedAt ?? now,
          revision: testimonial.revision + 1,
          updatedAt: now,
        })
        .where(eq(testimonials.id, testimonial.id));
      await enqueuePublicSync(tx, 'testimoni');
      await writeAudit(tx, {
        actor,
        action: 'testimonial.publish',
        entityType: 'testimonial',
        entityId: testimonial.id,
        fields: ['status', ...(translation === testimonial.translation ? [] : ['translation'])],
      });
      return { entityId: testimonial.id };
    },
    load: findTestimonial,
  });
}

/** Ends a quote or a request for one, for good. A client who changes their mind can get a new request. */
export async function withdrawTestimonial(
  id: string,
  reason: string,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<TestimonialRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'testimonial.withdraw',
    input: { id, reason },
    run: async (tx) => {
      const testimonial = await lockTestimonial(tx, id);
      if ('ok' in testimonial) return testimonial;
      if (testimonial.status === 'ditarik') return showcaseRefusal('testimonial_withdrawn');
      await tx
        .update(testimonials)
        .set({ status: 'ditarik', withdrawReason: reason, revision: testimonial.revision + 1, updatedAt: new Date() })
        .where(eq(testimonials.id, testimonial.id));
      await replaceReviewLinks(tx, { kind: 'testimonial', targetId: testimonial.id }, actor);
      if (testimonial.status === 'terbit') await enqueuePublicSync(tx, 'testimoni');
      await writeAudit(tx, { actor, action: 'testimonial.withdraw', entityType: 'testimonial', entityId: testimonial.id, fields: ['status'] });
      return { entityId: testimonial.id };
    },
    load: findTestimonial,
  });
}

export const testimonialReview: ReviewKindRules = {
  itemRefs: () => [MAIN_ITEM],
  accepts: ({ decision, payload }) =>
    decision === 'setuju' ? testimonialSubmissionSchema.safeParse(payload).success : decision === 'tolak' && payload === null,
  lock: async (tx, { link, client, actor }) => {
    if (!isUuid(link.targetId)) return null;
    const [testimonial] = await tx.select().from(testimonials).where(eq(testimonials.id, link.targetId)).for('no key update');
    if (!testimonial || testimonial.clientId !== client.id) return null;
    const isWaiting = testimonial.status === 'diminta';
    return {
      isOpen: () => isWaiting,
      apply: async ({ decision, payload }, decidedAt) => {
        const given = decision === 'setuju' ? testimonialSubmissionSchema.parse(payload) : null;
        await tx
          .update(testimonials)
          .set({
            ...(given
              ? {
                  quote: given.quote,
                  personName: given.personName,
                  personRole: given.personRole,
                  consentAt: decidedAt,
                  status: 'diterima' as const,
                }
              : { status: 'ditarik' as const }),
            revision: testimonial.revision + 1,
            updatedAt: decidedAt,
          })
          .where(eq(testimonials.id, testimonial.id));
        await writeAudit(tx, {
          actor,
          action: given ? 'testimonial.receive' : 'testimonial.decline',
          entityType: 'testimonial',
          entityId: testimonial.id,
          fields: ['status'],
        });
        await recordClientActivity(tx, client.id, todayJakarta(decidedAt));
      },
      renewUntil: (now) => (isWaiting ? lastMoment(now) : showcaseRefusal('testimonial_not_waiting')),
    };
  },
};

/** For `anonymizeClient`: takes every quote off the site, and removes what was said and by whom. */
export async function clearTestimonials(tx: BusinessTx, clientId: string): Promise<string[]> {
  const found = await tx
    .select({ id: testimonials.id, status: testimonials.status })
    .from(testimonials)
    .where(eq(testimonials.clientId, clientId))
    .orderBy(testimonials.id)
    .for('no key update');
  if (found.length === 0) return [];
  const ids = found.map(({ id }) => id);
  await tx
    .update(testimonials)
    .set({
      status: 'ditarik',
      quote: null,
      translation: null,
      personName: null,
      personRole: null,
      consentAt: null,
      withdrawReason: null,
      revision: sql`${testimonials.revision} + 1`,
      updatedAt: new Date(),
    })
    .where(inArray(testimonials.id, ids));
  if (found.some(({ status }) => status === 'terbit')) await enqueuePublicSync(tx, 'anonimkan');
  return ids;
}
