import crypto from 'node:crypto';
import { and, desc, eq, gte, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import {
  endOfDayJakarta,
  MAIN_ITEM,
  portfolioAnswerSchema,
  portfolioProblems,
  portfolioSnapshotSchema,
  SHOWCASE_MESSAGES,
  shiftDate,
  slugOf,
  todayJakarta,
  type OwnWorkInput,
  type PortfolioBody,
  type PortfolioDraft,
  type PortfolioInput,
  type PortfolioReviewSnapshot,
  type PortfolioSnapshot,
  type PublicImage,
  type PublicWorkDetail,
  type PublicWorkItem,
  type WorkImage,
  type WorkImageInput,
  type WorkKind,
  type WorkStatus,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { projects } from '../schema';
import { canonicalJson } from './canonical-json';
import { changedFields, conflict, NOT_FOUND, recordClientActivity, type ClientRecord } from './client-lock';
import { attachFile, detachFile, discardFiles } from './files';
import { LIST_LIMIT, limitedList, matchesText, type LimitedList } from './lists';
import { lockProject } from './projects';
import { enqueuePublicSync } from './public-sync';
import { showcaseLinks, showcaseRefusal, withToken, type ShowcaseLink } from './reports';
import { createReviewLink, replaceReviewLinks, type ReviewKindRules } from './review-links';
import { getBusinessDb, runMutation, writeAudit, type Actor, type BusinessTx, type MutationFailure, type MutationResult } from './runtime';
import { clientProjects, clients, reviewDecisions, reviewLinks } from './schema';

/*
 * The portfolio of the public site: rows of `projects`. `body_json.draft` is what colonyhub works on, and
 * `body_json.published` is the whole page as the client permitted it. The site reads only the second.
 */

const PERMISSION_DAYS = 30;
const lastMoment = (now: Date) => endOfDayJakarta(shiftDate(todayJakarta(now), { days: PERMISSION_DAYS }));

export type PortfolioRecord = typeof projects.$inferSelect;
type WorkBody = { draft: PortfolioDraft; published: PortfolioSnapshot | null };

/** Null for a row from before this editor. */
export function workBody(row: Pick<PortfolioRecord, 'bodyJson'>): WorkBody | null {
  const body = row.bodyJson as Partial<WorkBody> | null;
  return body && typeof body === 'object' && 'draft' in body && body.draft ? { draft: body.draft, published: body.published ?? null } : null;
}

const imagesOf = (work: PortfolioDraft | PortfolioSnapshot | null): WorkImage[] =>
  work ? [...(work.heroImage ? [work.heroImage] : []), ...work.gallery] : [];
const fileIdsOf = (work: PortfolioDraft | PortfolioSnapshot | null) =>
  imagesOf(work).flatMap(({ fileId }) => (fileId ? [fileId] : []));

/* ---------------------------------------------------------------- reading */

export type PortfolioListItem = {
  id: string;
  title: string;
  kind: WorkKind;
  status: WorkStatus;
  clientName: string | null;
  slug: string;
  isEditable: boolean;
};

export async function listPortfolio(
  filter: { q?: string; status?: WorkStatus; kind?: WorkKind } = {},
): Promise<LimitedList<PortfolioListItem>> {
  const { q, status, kind } = filter;
  const rows = await getBusinessDb()
    .select()
    .from(projects)
    .where(
      and(
        status ? eq(projects.status, status) : undefined,
        kind ? eq(projects.kind, kind) : undefined,
        matchesText(q, projects.title, projects.clientName),
      ),
    )
    .orderBy(desc(projects.updatedAt), projects.id)
    .limit(LIST_LIMIT + 1);
  return limitedList(
    rows.map((row) => ({
      id: row.id,
      title: row.title,
      kind: row.kind,
      status: row.status,
      clientName: row.clientName,
      slug: row.slug,
      isEditable: workBody(row) !== null,
    })),
  );
}

export type PortfolioDetail = {
  id: string;
  revision: number;
  status: WorkStatus;
  draft: PortfolioDraft;
  published: PortfolioSnapshot | null;
  permissionNote: string | null;
  /** The client agreed to the draft as it is now. */
  permission: { showClientName: boolean } | null;
  /** The address was public once, so it stays. */
  isSlugLocked: boolean;
  withdrawnAt: Date | null;
  withdrawReason: string | null;
  /** Null for own work. */
  project: { id: string; name: string; clientName: string } | null;
  locale: 'id' | 'en';
  links: ShowcaseLink[];
};

export async function getPortfolio(id: string): Promise<PortfolioDetail | null> {
  if (!isUuid(id)) return null;
  const db = getBusinessDb();
  const [found] = await db
    .select({ work: projects, projectName: clientProjects.name, clientName: clients.name, locale: clients.locale })
    .from(projects)
    .leftJoin(clientProjects, eq(clientProjects.id, projects.clientProjectId))
    .leftJoin(clients, eq(clients.id, clientProjects.clientId))
    .where(eq(projects.id, id));
  const body = found && workBody(found.work);
  if (!found || !body) return null;
  const { work, projectName, clientName, locale } = found;
  const [links, permission] = await Promise.all([showcaseLinks('portfolio', [work.id]), permissionOf(db, work)]);
  return {
    id: work.id,
    revision: work.revision,
    status: work.status,
    ...body,
    permissionNote: work.permissionNote,
    permission,
    isSlugLocked: work.publishedAt !== null,
    withdrawnAt: work.withdrawnAt,
    withdrawReason: work.withdrawReason,
    project: work.clientProjectId ? { id: work.clientProjectId, name: projectName!, clientName: clientName! } : null,
    locale: locale ?? 'id',
    links: links.get(work.id) ?? [],
  };
}

async function permissionOf(
  tx: Pick<BusinessTx, 'select'>,
  { permissionLinkId }: Pick<PortfolioRecord, 'permissionLinkId'>,
): Promise<{ showClientName: boolean } | null> {
  if (!permissionLinkId) return null;
  const [answer] = await tx
    .select({ payload: reviewDecisions.payloadJson })
    .from(reviewDecisions)
    .where(and(eq(reviewDecisions.linkId, permissionLinkId), eq(reviewDecisions.decision, 'setuju')));
  return portfolioAnswerSchema.safeParse(answer?.payload).data ?? null;
}

/* ---------------------------------------------------------------- the public site */

type Locale = 'en' | 'id';
const isPublished = and(eq(projects.status, 'published'), isNotNull(sql`${projects.bodyJson} -> 'published' ->> 'slug'`));

const publicImage = ({ src, width, height, alt }: WorkImage, locale: Locale): PublicImage => ({ src, width, height, alt: alt[locale] });

function publicItem(row: PortfolioRecord, work: PortfolioSnapshot, locale: Locale): PublicWorkItem {
  const { title, summary } = work.body[locale];
  return {
    slug: work.slug,
    kind: work.kind,
    clientName: work.clientName,
    year: work.year,
    serviceSlugs: work.serviceSlugs,
    title,
    summary,
    heroImage: publicImage(work.heroImage, locale),
    publishedAt: (row.publishedAt ?? row.updatedAt).toISOString(),
  };
}

/** The latest first. Nothing here says which project or client it came from, only what the client permitted. */
export async function listPublishedWork(locale: Locale): Promise<PublicWorkItem[]> {
  const rows = await getBusinessDb()
    .select()
    .from(projects)
    .where(isPublished)
    .orderBy(desc(projects.publishedAt), projects.id)
    .limit(LIST_LIMIT);
  return rows.map((row) => publicItem(row, workBody(row)!.published!, locale));
}

/** For the menu, which has no Work link until there is work. */
export async function hasPublishedWork(): Promise<boolean> {
  const rows = await getBusinessDb().select({ id: projects.id }).from(projects).where(isPublished).limit(1);
  return rows.length > 0;
}

export async function getPublishedWork(locale: Locale, slug: string): Promise<PublicWorkDetail | null> {
  const [row] = await getBusinessDb().select().from(projects).where(and(eq(projects.slug, slug), isPublished));
  if (!row) return null;
  const work = workBody(row)!.published!;
  const { challenge, approach, execution, outcomes } = work.body[locale];
  return {
    ...publicItem(row, work, locale),
    challenge,
    approach,
    execution,
    outcomes: outcomes.map(({ text, source }) => ({ text, source })),
    gallery: work.gallery.map((image) => publicImage(image, locale)),
  };
}

/* ---------------------------------------------------------------- writing */

async function findWork(tx: Pick<BusinessTx, 'select'>, id: string): Promise<PortfolioRecord | null> {
  if (!isUuid(id)) return null;
  const [work] = await tx.select().from(projects).where(eq(projects.id, id));
  return work ?? null;
}

type LockedWork = { client: ClientRecord | null; work: PortfolioRecord; body: WorkBody };

/** The client and its project first, as client-lock.ts says. Own work has neither. */
async function lockWork(tx: BusinessTx, id: string): Promise<LockedWork | MutationFailure> {
  const found = await findWork(tx, id);
  if (!found) return NOT_FOUND;
  const locked = found.clientProjectId ? await lockProject(tx, found.clientProjectId) : null;
  if (locked && 'ok' in locked) return locked;
  const [work] = await tx.select().from(projects).where(eq(projects.id, found.id)).for('no key update');
  if (!work) return NOT_FOUND;
  const body = workBody(work);
  return body ? { client: locked?.client ?? null, work, body } : showcaseRefusal('portfolio_not_editable');
}

const EMPTY_TEXT = { summary: '', challenge: '', approach: '', execution: '', outcomes: [] };
const emptyBody = (title: string): PortfolioBody => ({ en: { title, ...EMPTY_TEXT }, id: { title, ...EMPTY_TEXT } });

/** The older columns, which the lists of colonyhub use. */
const columnsOf = (draft: PortfolioDraft) => ({
  slug: draft.slug,
  title: draft.body.id.title || draft.body.en.title || 'Untitled',
  summary: draft.body.id.summary,
  kind: draft.kind,
  clientName: draft.clientName,
  year: draft.year,
  serviceSlugs: draft.serviceSlugs,
  heroImageJson: draft.heroImage,
});

async function isSlugTaken(tx: BusinessTx, slug: string, exceptId?: string): Promise<boolean> {
  const [other] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.slug, slug), exceptId ? ne(projects.id, exceptId) : undefined));
  return other !== undefined;
}

async function insertWork(
  tx: BusinessTx,
  draft: PortfolioDraft,
  extra: { clientProjectId?: string; permissionNote?: string },
  actor: Actor,
): Promise<{ entityId: string }> {
  const [created] = await tx
    .insert(projects)
    .values({ ...columnsOf(draft), ...extra, bodyJson: { draft, published: null } satisfies WorkBody })
    .returning({ id: projects.id });
  await writeAudit(tx, { actor, action: 'portfolio.create', entityType: 'portfolio', entityId: created!.id });
  return { entityId: created!.id };
}

/** Its address does not name the client, who may want to stay unnamed. Someone can choose another one. */
export async function createPortfolioFromProject(
  clientProjectId: string,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<PortfolioRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'portfolio.create',
    input: { clientProjectId },
    run: async (tx) => {
      const locked = await lockProject(tx, clientProjectId);
      if ('ok' in locked) return locked === NOT_FOUND ? showcaseRefusal('project_not_found') : locked;
      const { client, project } = locked;
      const [existing] = await tx.select({ id: projects.id }).from(projects).where(eq(projects.clientProjectId, project.id));
      if (existing) return showcaseRefusal('portfolio_exists');
      const draft: PortfolioDraft = {
        slug: `work-${crypto.randomBytes(4).toString('hex')}`,
        kind: 'client',
        clientName: client.name,
        year: Number(project.startOn.slice(0, 4)),
        serviceSlugs: project.units,
        heroImage: null,
        gallery: [],
        body: emptyBody(project.name.slice(0, 120)),
      };
      return insertWork(tx, draft, { clientProjectId: project.id }, actor);
    },
    load: findWork,
  });
}

/** Work of colonyhub itself, or a concept. No client has to permit it, but a note says why it may be shown. */
export async function createOwnWork(
  input: OwnWorkInput,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<PortfolioRecord>> {
  const { kind, title } = input;
  return runMutation({
    actor,
    operationId,
    kind: 'portfolio.create_own',
    input: { kind, title },
    run: async (tx) => {
      const wanted = slugOf(title);
      const slug = (await isSlugTaken(tx, wanted)) ? `${wanted.slice(0, 71)}-${crypto.randomBytes(4).toString('hex')}` : wanted;
      const draft: PortfolioDraft = {
        slug,
        kind,
        clientName: null,
        year: Number(todayJakarta().slice(0, 4)),
        serviceSlugs: [],
        heroImage: null,
        gallery: [],
        body: emptyBody(title),
      };
      return insertWork(tx, draft, {}, actor);
    },
    load: findWork,
  });
}

/**
 * Stores the draft. When it changes, what the client permitted no longer covers it: the link closes and a
 * new permission is needed. What is on the site stays as it is until that is there.
 *
 * `sources` has the public address of images that were uploaded since, by the id of the file. It is no
 * part of the operation, because the server looks it up.
 */
export async function savePortfolio(
  id: string,
  input: PortfolioInput,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
  { sources = {} }: { sources?: Record<string, string> } = {},
): Promise<MutationResult<PortfolioRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'portfolio.save',
    input: { id, input, expectedRevision },
    run: async (tx) => {
      const locked = await lockWork(tx, id);
      if ('ok' in locked) return locked;
      const { work, body } = locked;
      if (work.revision !== expectedRevision) return conflict(work.revision);
      const { slug, clientName, year, serviceSlugs, permissionNote } = input;
      const refuseAt = (code: 'slug_locked' | 'slug_taken' | 'image_unavailable', field: string) =>
        showcaseRefusal(code, { [field]: SHOWCASE_MESSAGES[code] });
      if (slug !== body.draft.slug) {
        if (work.publishedAt) return refuseAt('slug_locked', 'slug');
        if (await isSlugTaken(tx, slug, work.id)) return refuseAt('slug_taken', 'slug');
      }

      const known = new Map([...imagesOf(body.published), ...imagesOf(body.draft)].map(({ fileId, src }) => [fileId, src]));
      const added = new Set<string>();
      const withSource = ({ fileId, width, height, alt }: WorkImageInput): WorkImage | null => {
        if (fileId === null) return { fileId, src: '', width, height, alt };
        const src = known.get(fileId) ?? sources[fileId];
        if (src === undefined) return null;
        if (!known.has(fileId)) added.add(fileId);
        return { fileId, src, width, height, alt };
      };
      const heroImage = input.heroImage && withSource(input.heroImage);
      if (input.heroImage && !heroImage) return refuseAt('image_unavailable', 'heroImage');
      const gallery = input.gallery.map(withSource);
      const missing = gallery.indexOf(null);
      if (missing >= 0) return refuseAt('image_unavailable', `gallery.${missing}`);
      for (const fileId of added) {
        if (await attachFile(tx, { fileId, ownerType: 'portfolio', ownerId: work.id, actor })) continue;
        const index = gallery.findIndex((image) => image?.fileId === fileId);
        return refuseAt('image_unavailable', heroImage?.fileId === fileId ? 'heroImage' : `gallery.${index}`);
      }

      const { kind } = body.draft;
      const draft: PortfolioDraft = {
        slug,
        kind,
        clientName: kind === 'client' ? clientName : null,
        year,
        serviceSlugs,
        heroImage,
        gallery: gallery as WorkImage[],
        body: input.body,
      };
      const isChanged = canonicalJson(draft) !== canonicalJson(body.draft);
      const inUse = new Set([...fileIdsOf(draft), ...fileIdsOf(body.published)]);
      for (const fileId of fileIdsOf(body.draft)) if (!inUse.has(fileId)) await detachFile(tx, fileId);

      // An old note says that the client permitted the old content.
      const isStaleNote = isChanged && kind === 'client' && permissionNote === work.permissionNote;
      const values = { ...columnsOf(draft), permissionNote: isStaleNote ? null : permissionNote };
      await tx
        .update(projects)
        .set({
          ...values,
          bodyJson: { draft, published: body.published } satisfies WorkBody,
          ...(isChanged ? { permissionLinkId: null, status: body.published ? 'published' : 'draft' } : {}),
          revision: work.revision + 1,
          updatedAt: new Date(),
        })
        .where(eq(projects.id, work.id));
      if (isChanged && kind === 'client') await replaceReviewLinks(tx, { kind: 'portfolio', targetId: work.id }, actor);
      const fields = [...changedFields(work, values), ...(isChanged ? ['draft'] : [])];
      await writeAudit(tx, { actor, action: 'portfolio.update', entityType: 'portfolio', entityId: work.id, fields });
      return { entityId: work.id };
    },
    load: findWork,
  });
}

/** Asks the client whether this may be shown, and under its name. `rawToken` is in this answer only. */
export async function requestPortfolioPermission(
  id: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ linkId: string; rawToken: string | null }>> {
  return withToken((keep) =>
    runMutation({
      actor,
      operationId,
      kind: 'portfolio.request_permission',
      input: { id, expectedRevision },
      run: async (tx) => {
        const locked = await lockWork(tx, id);
        if ('ok' in locked) return locked;
        const { client, work, body } = locked;
        if (work.revision !== expectedRevision) return conflict(work.revision);
        if (!client || body.draft.kind !== 'client') return showcaseRefusal('portfolio_not_client');
        if (work.permissionLinkId) return showcaseRefusal('permission_given');
        const problems = portfolioProblems(body.draft);
        if (problems) return showcaseRefusal(problems.code, problems.issues);
        const now = new Date();
        const today = todayJakarta(now);
        await replaceReviewLinks(tx, { kind: 'portfolio', targetId: work.id }, actor);
        const snapshot: PortfolioReviewSnapshot = {
          clientName: client.name,
          sentOn: today,
          work: portfolioSnapshotSchema.parse(body.draft),
        };
        const link = await createReviewLink(tx, {
          kind: 'portfolio',
          targetId: work.id,
          clientId: client.id,
          locale: client.locale,
          snapshot,
          expiresAt: lastMoment(now),
          actor,
        });
        keep(link.rawToken);
        await tx
          .update(projects)
          .set({ status: body.published ? 'published' : 'review', revision: work.revision + 1, updatedAt: now })
          .where(eq(projects.id, work.id));
        await recordClientActivity(tx, client.id, today);
        await writeAudit(tx, { actor, action: 'portfolio.request_permission', entityType: 'portfolio', entityId: work.id, fields: ['status'] });
        return { entityId: link.linkId };
      },
      load: async (_tx, linkId) => ({ linkId }),
    }),
  );
}

/** Whether the client can still answer. Then nothing is published without that answer. */
async function isWaitingForClient(tx: BusinessTx, workId: string): Promise<boolean> {
  const [waiting] = await tx
    .select({ id: reviewLinks.id })
    .from(reviewLinks)
    .leftJoin(reviewDecisions, eq(reviewDecisions.linkId, reviewLinks.id))
    .where(
      and(
        eq(reviewLinks.kind, 'portfolio'),
        eq(reviewLinks.targetId, workId),
        isNull(reviewLinks.revokedAt),
        gte(reviewLinks.expiresAt, new Date()),
        isNull(reviewDecisions.linkId),
      ),
    )
    .limit(1);
  return waiting !== undefined;
}

/** "PT Contoh Satu Tbk" is just as known as "Contoh Satu". */
const withoutLegalForm = (name: string) => name.replace(/^(pt|cv|ud|pd|fa)\.?\s+/i, '').replace(/[\s,]+(\(persero\)|persero|tbk)\.?$/i, '');

/** The parts in which a reader could see who the client is. */
function namesClient(work: PortfolioSnapshot, names: string[]): boolean {
  const texts = [
    ...[work.body.en, work.body.id].flatMap(({ title, summary, challenge, approach, execution, outcomes }) => [
      ...[title, summary, challenge, approach, execution],
      ...outcomes.flatMap(({ text, source }) => [text, source]),
    ]),
    ...imagesOf(work).flatMap(({ alt }) => [alt.en, alt.id]),
  ].map((text) => text.toLowerCase());
  return names
    .map((name) => withoutLegalForm(name.trim()).toLowerCase())
    .filter((name) => name.length >= 3)
    .some((name) => work.slug.includes(slugOf(name)) || texts.some((text) => text.includes(name)));
}

/** Puts the draft on the site, as it is now and only with the permission that belongs to it. */
export async function publishPortfolio(
  id: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<PortfolioRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'portfolio.publish',
    input: { id, expectedRevision },
    run: async (tx) => {
      const locked = await lockWork(tx, id);
      if ('ok' in locked) return locked;
      const { client, work, body } = locked;
      if (work.revision !== expectedRevision) return conflict(work.revision);
      const problems = portfolioProblems(body.draft);
      if (problems) return showcaseRefusal(problems.code, problems.issues);
      const permission = await permissionOf(tx, work);
      if (!permission) {
        if (await isWaitingForClient(tx, work.id)) return showcaseRefusal('permission_waiting');
        if (!work.permissionNote) return showcaseRefusal('permission_missing');
      }
      const draft = portfolioSnapshotSchema.parse(body.draft);
      const published = permission?.showClientName === false ? { ...draft, clientName: null } : draft;
      if (permission?.showClientName === false && namesClient(published, [client!.name, client!.billingName ?? '', draft.clientName ?? ''])) {
        return showcaseRefusal('client_name_shown');
      }
      if (canonicalJson(published) === canonicalJson(body.published)) return showcaseRefusal('already_published');
      const inUse = new Set(fileIdsOf(published));
      await discardFiles(tx, fileIdsOf(body.published).filter((fileId) => !inUse.has(fileId)));
      const now = new Date();
      await tx
        .update(projects)
        .set({
          bodyJson: { draft: body.draft, published } satisfies WorkBody,
          status: 'published',
          permissionsApproved: true,
          // Of this version, for the site map and the order on the site.
          publishedAt: now,
          withdrawnAt: null,
          withdrawReason: null,
          revision: work.revision + 1,
          updatedAt: now,
        })
        .where(eq(projects.id, work.id));
      await enqueuePublicSync(tx, 'portofolio');
      await writeAudit(tx, { actor, action: 'portfolio.publish', entityType: 'portfolio', entityId: work.id, fields: ['status'] });
      return { entityId: work.id };
    },
    load: findWork,
  });
}

/**
 * Takes work off the site for good: another permission is needed to show it again. Its images are removed
 * from the public store, so the draft asks to upload them again.
 */
export async function withdrawPortfolio(
  id: string,
  reason: string,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<PortfolioRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'portfolio.withdraw',
    input: { id, reason },
    run: async (tx) => {
      const locked = await lockWork(tx, id);
      if ('ok' in locked) return locked;
      const { work, body } = locked;
      if (!body.published) return showcaseRefusal('not_published');
      await takeDown(tx, work, body, { withdrawReason: reason }, actor);
      return { entityId: work.id };
    },
    load: findWork,
  });
}

async function takeDown(
  tx: BusinessTx,
  work: PortfolioRecord,
  body: WorkBody,
  values: Partial<typeof projects.$inferInsert>,
  actor: Actor,
): Promise<void> {
  const gone = new Set(fileIdsOf(body.published));
  const emptied = (image: WorkImage): WorkImage =>
    image.fileId && gone.has(image.fileId) ? { ...image, fileId: null, src: '' } : image;
  const draft: PortfolioDraft = {
    ...body.draft,
    heroImage: body.draft.heroImage && emptied(body.draft.heroImage),
    gallery: body.draft.gallery.map(emptied),
  };
  const now = new Date();
  await discardFiles(tx, [...gone]);
  await tx
    .update(projects)
    .set({
      heroImageJson: draft.heroImage,
      bodyJson: { draft, published: null } satisfies WorkBody,
      status: 'archived',
      permissionsApproved: false,
      permissionLinkId: null,
      // For own work the note still holds.
      permissionNote: body.draft.kind === 'client' ? null : work.permissionNote,
      withdrawnAt: now,
      revision: work.revision + 1,
      updatedAt: now,
      ...values,
    })
    .where(eq(projects.id, work.id));
  await replaceReviewLinks(tx, { kind: 'portfolio', targetId: work.id }, actor);
  await enqueuePublicSync(tx, 'portofolio');
  await writeAudit(tx, { actor, action: 'portfolio.withdraw', entityType: 'portfolio', entityId: work.id, fields: ['status'] });
}

/** A new link always closes the one before it, so a link that is open shows the draft as it is. */
export const portfolioReview: ReviewKindRules = {
  itemRefs: () => [MAIN_ITEM],
  accepts: ({ decision, payload }) =>
    decision === 'setuju' ? portfolioAnswerSchema.safeParse(payload).success : payload === null,
  lock: async (tx, { link, client, actor }) => {
    const found = await findWork(tx, link.targetId);
    if (!found?.clientProjectId) return null;
    const [project] = await tx
      .select({ clientId: clientProjects.clientId })
      .from(clientProjects)
      .where(eq(clientProjects.id, found.clientProjectId))
      .for('no key update');
    const [work] = await tx.select().from(projects).where(eq(projects.id, found.id)).for('no key update');
    const body = work && workBody(work);
    if (!work || !body || project?.clientId !== client.id) return null;
    const isWaiting = work.permissionLinkId === null;
    return {
      isOpen: () => isWaiting,
      apply: async ({ decision, payload }, decidedAt) => {
        const isPermitted = decision === 'setuju';
        // The name leaves the draft as well, or a later version could bring it back with only a note.
        const isUnnamed = portfolioAnswerSchema.safeParse(payload).data?.showClientName === false;
        await tx
          .update(projects)
          .set({
            permissionLinkId: isPermitted ? link.id : null,
            // An older note does not outweigh what the client says now.
            ...(isPermitted ? {} : { permissionNote: null }),
            ...(isUnnamed
              ? { clientName: null, bodyJson: { ...body, draft: { ...body.draft, clientName: null } } satisfies WorkBody }
              : {}),
            status: body.published ? 'published' : isPermitted ? 'review' : 'draft',
            revision: work.revision + 1,
            updatedAt: decidedAt,
          })
          .where(eq(projects.id, work.id));
        await writeAudit(tx, {
          actor,
          action: isPermitted ? 'portfolio.permit' : 'portfolio.decline',
          entityType: 'portfolio',
          entityId: work.id,
          fields: ['permission'],
        });
        await recordClientActivity(tx, client.id, todayJakarta(decidedAt));
      },
      renewUntil: (now) => (isWaiting ? lastMoment(now) : showcaseRefusal('portfolio_not_waiting')),
    };
  },
};

/** For `anonymizeClient`: nothing of the client stays on the site, in the draft or in the public store. */
export async function clearPortfolio(tx: BusinessTx, clientId: string): Promise<string[]> {
  const ofClient = tx.select({ id: clientProjects.id }).from(clientProjects).where(eq(clientProjects.clientId, clientId));
  const works = await tx
    .select()
    .from(projects)
    .where(inArray(projects.clientProjectId, ofClient))
    .orderBy(projects.id)
    .for('no key update');
  const updatedAt = new Date();
  for (const work of works) {
    const body = workBody(work);
    const draft: PortfolioDraft = {
      slug: `work-${crypto.randomBytes(4).toString('hex')}`,
      kind: 'client',
      clientName: null,
      year: null,
      serviceSlugs: body?.draft.serviceSlugs ?? [],
      heroImage: null,
      gallery: [],
      body: emptyBody('Deleted portfolio item'),
    };
    await discardFiles(tx, [...fileIdsOf(body?.draft ?? null), ...fileIdsOf(body?.published ?? null)]);
    await tx
      .update(projects)
      .set({
        ...columnsOf(draft),
        bodyJson: { draft, published: null } satisfies WorkBody,
        seoJson: null,
        status: 'archived',
        permissionsApproved: false,
        permissionLinkId: null,
        permissionNote: null,
        withdrawnAt: work.withdrawnAt ?? updatedAt,
        withdrawReason: null,
        revision: work.revision + 1,
        updatedAt,
      })
      .where(eq(projects.id, work.id));
  }
  if (works.some((work) => workBody(work)?.published)) await enqueuePublicSync(tx, 'anonimkan');
  return works.map(({ id }) => id);
}
