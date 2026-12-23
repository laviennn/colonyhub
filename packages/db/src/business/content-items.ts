import { and, asc, eq, inArray, isNull, ne, notExists, or, sql } from 'drizzle-orm';
import {
  canMoveContent,
  contentMoveNeedsConfirm,
  endOfDayJakarta,
  MAX_CONTENT_PER_LINK,
  periodRange,
  periodSchema,
  REVIEWED_CONTENT_FIELDS,
  shiftDate,
  todayJakarta,
  type ContentItemInput,
  type ContentMove,
  type ContentReviewRequest,
  type ContentSnapshot,
  type ContentSnapshotItem,
  type ContentStatus,
  type Period,
  type TeamStatus,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import {
  changedFields,
  conflict,
  lockEditableClient,
  NOT_FOUND,
  recordClientActivity,
  storedId,
} from './client-lock';
import { isUsableFilter, LIST_LIMIT, limitedList, type LimitedList } from './lists';
import { refuseMember } from './projects';
import { createReviewLink, type ReviewKindRules, type ReviewLinkRow } from './review-links';
import {
  getBusinessDb,
  runMutation,
  writeAudit,
  type Actor,
  type BusinessTx,
  type MutationFailure,
  type MutationResult,
} from './runtime';
import { clientProjects, clients, contentItems, reviewDecisions, reviewLinks, teamMembers } from './schema';
import { refuseProject, socialRefusal } from './social-shared';

/*
 * The content calendar. Every write holds the client, then the items in the order of their ids, then a
 * link. An item never moves to another client.
 */

type ContentItemRow = typeof contentItems.$inferSelect;
export type ContentItemRecord = ContentItemRow & {
  clientName: string;
  projectName: string | null;
  assigneeName: string | null;
  assigneeStatus: TeamStatus | null;
  /** It waits for the client, but no link takes an answer to it as it is now. */
  needsResend: boolean;
};

const LINK_DAYS = 14;

/* ---------------------------------------------------------------- reading */

/** Whether the client can answer it now. In plain text for the reason given in finance-shared.ts. */
const isAnswerable = sql`(content_items.status = 'menunggu_klien' and exists (
  select 1 from review_links link, jsonb_array_elements(coalesce(link.snapshot_json->'items', '[]'::jsonb)) shown
  where link.id = content_items.review_link_id and link.revoked_at is null and link.expires_at > now()
    and shown->>'id' = content_items.id::text
    and (shown->>'reviewRevision')::int = content_items.review_revision
))`;

const selectItems = (db: Pick<BusinessTx, 'select'>) =>
  db
    .select({
      item: contentItems,
      clientName: clients.name,
      projectName: clientProjects.name,
      assigneeName: teamMembers.name,
      assigneeStatus: teamMembers.status,
      needsResend: sql<boolean>`(content_items.status = 'menunggu_klien' and not ${isAnswerable})`,
    })
    .from(contentItems)
    .innerJoin(clients, eq(clients.id, contentItems.clientId))
    .leftJoin(clientProjects, eq(clientProjects.id, contentItems.projectId))
    .leftJoin(teamMembers, eq(teamMembers.id, contentItems.assigneeId));

async function findItem(db: Pick<BusinessTx, 'select'>, id: string): Promise<ContentItemRecord | null> {
  const [found] = await selectItems(db).where(eq(contentItems.id, id));
  if (!found) return null;
  const { item, ...names } = found;
  return { ...item, ...names };
}

export async function getContentItem(id: string): Promise<ContentItemRecord | null> {
  return isUuid(id) ? findItem(getBusinessDb(), id) : null;
}

/**
 * The content of a month by date and time, and with `includeUnplanned` also what has no date yet, at the
 * end. Cancelled content only comes when `status` asks for it.
 */
export async function listContentItems(filter: {
  clientId?: string;
  period: Period;
  status?: ContentStatus;
  includeUnplanned?: boolean;
}): Promise<LimitedList<ContentItemRecord>> {
  const { clientId, period, status, includeUnplanned = false } = filter;
  if (!isUsableFilter({ ids: [clientId] }) || !periodSchema.safeParse(period).success) {
    return limitedList<ContentItemRecord>([]);
  }
  const { start, end } = periodRange(period);
  const inMonth = sql`${contentItems.plannedOn} between ${start}::date and ${end}::date`;
  const rows = await selectItems(getBusinessDb())
    .where(
      and(
        includeUnplanned ? or(inMonth, isNull(contentItems.plannedOn)) : inMonth,
        clientId ? eq(contentItems.clientId, clientId) : undefined,
        status ? eq(contentItems.status, status) : ne(contentItems.status, 'batal'),
      ),
    )
    // Postgres puts what has no date or time last.
    .orderBy(asc(contentItems.plannedOn), asc(contentItems.plannedTime), asc(contentItems.title), asc(contentItems.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(rows.map(({ item, ...names }) => ({ ...item, ...names })));
}

/** What the client can still answer through this link, for its page. */
export async function answerableContentIds(linkId: string): Promise<string[]> {
  const rows = await getBusinessDb()
    .select({ id: contentItems.id })
    .from(contentItems)
    .where(and(eq(contentItems.reviewLinkId, linkId), isAnswerable));
  return rows.map(({ id }) => id);
}

/* ---------------------------------------------------------------- writing */

/** The item, locked after its client. */
async function lockItem(
  tx: BusinessTx,
  id: string,
  expectedRevision: number | undefined,
): Promise<{ item: ContentItemRow } | MutationFailure> {
  const [found] = isUuid(id)
    ? await tx.select({ clientId: contentItems.clientId }).from(contentItems).where(eq(contentItems.id, id))
    : [];
  if (!found) return NOT_FOUND;
  const client = await lockEditableClient(tx, found.clientId);
  if ('ok' in client) return client;
  const [item] = await tx.select().from(contentItems).where(eq(contentItems.id, id)).for('no key update');
  if (!item) return NOT_FOUND;
  if (item.revision !== expectedRevision) return conflict(item.revision);
  return item.status === 'batal' ? socialRefusal('content_cancelled') : { item };
}

/**
 * New content starts as an idea or as work in progress; every other step is `moveContentItem`. A change of
 * what the client approves closes a pending answer for this item, and the item has to be sent again.
 */
export async function saveContentItem(
  input: ContentItemInput & { id?: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ContentItemRecord>> {
  const { id, expectedRevision, channel, format, title, brief, caption, assetUrl, status, plannedOn, plannedTime, publishedUrl } = input;
  const clientId = storedId(input.clientId);
  const projectId = storedId(input.projectId);
  const assigneeId = storedId(input.assigneeId);
  const values = { projectId, channel, format, title, brief, caption, assetUrl, plannedOn, plannedTime, publishedUrl, assigneeId };
  return runMutation({
    actor,
    operationId,
    kind: 'content.save',
    input,
    run: async (tx) => {
      const locked = id === undefined ? null : await lockItem(tx, id, expectedRevision);
      if (locked && 'ok' in locked) return locked;
      const stored = locked?.item ?? null;
      if (!stored) {
        const client = await lockEditableClient(tx, clientId);
        if ('ok' in client) return client;
      }
      if (stored && stored.clientId !== clientId) return socialRefusal('client_fixed', 'clientId');
      const isAllowed = stored
        ? status === undefined || status === stored.status
        : status === undefined || status === 'ide' || status === 'dikerjakan';
      if (!isAllowed) return socialRefusal('move_separately', 'status');
      if (stored?.status === 'dijadwalkan' && plannedOn === null) return socialRefusal('planned_date_required', 'plannedOn');
      if (stored?.status === 'tayang' && publishedUrl === null) return socialRefusal('published_url_required', 'publishedUrl');
      const refused =
        (projectId && projectId !== stored?.projectId ? await refuseProject(tx, clientId, projectId) : null) ??
        (assigneeId && assigneeId !== stored?.assigneeId ? await refuseMember(tx, assigneeId) : null);
      if (refused) return refused;

      if (!stored) {
        const [created] = await tx
          .insert(contentItems)
          .values({ ...values, clientId, status })
          .returning({ id: contentItems.id });
        const entityId = created!.id;
        await writeAudit(tx, { actor, action: 'content.create', entityType: 'content', entityId });
        return { entityId };
      }
      const fields = changedFields(stored, values);
      const isReviewed = REVIEWED_CONTENT_FIELDS.some((field) => fields.includes(field));
      await tx
        .update(contentItems)
        .set({
          ...values,
          reviewRevision: stored.reviewRevision + (isReviewed ? 1 : 0),
          revision: stored.revision + 1,
          updatedAt: new Date(),
        })
        .where(eq(contentItems.id, stored.id));
      await writeAudit(tx, { actor, action: 'content.update', entityType: 'content', entityId: stored.id, fields });
      return { entityId: stored.id };
    },
    load: findItem,
  });
}

/** Moving on without the client needs `confirmSkipApproval`, and the audit says that it happened. */
export async function moveContentItem(
  id: string,
  input: ContentMove,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ContentItemRecord>> {
  const { status, confirmSkipApproval = false } = input;
  return runMutation({
    actor,
    operationId,
    kind: 'content.move',
    input: { ...input, id, expectedRevision },
    run: async (tx) => {
      // It has a permission of its own.
      if (status === 'batal') return socialRefusal('cancel_separately');
      const locked = await lockItem(tx, id, expectedRevision);
      if ('ok' in locked) return locked;
      const { item } = locked;
      if (status === 'menunggu_klien') return socialRefusal('review_needs_request');
      if (!canMoveContent(item.status, status)) return socialRefusal('content_move_unavailable');
      const publishedUrl = (status === 'tayang' ? input.publishedUrl : undefined) ?? item.publishedUrl;
      if (status === 'dijadwalkan' && item.plannedOn === null) return socialRefusal('planned_date_required', 'plannedOn');
      if (status === 'tayang' && publishedUrl === null) return socialRefusal('published_url_required', 'publishedUrl');
      const isSkipping = contentMoveNeedsConfirm(item.status, status);
      if (isSkipping && !confirmSkipApproval) return socialRefusal('needs_confirm');
      await tx
        .update(contentItems)
        .set({ status, publishedUrl, revision: item.revision + 1, updatedAt: new Date() })
        .where(eq(contentItems.id, item.id));
      await writeAudit(tx, {
        actor,
        action: isSkipping ? 'content.skip_approval' : 'content.move',
        entityType: 'content',
        entityId: item.id,
        fields: ['status'],
      });
      return { entityId: item.id };
    },
    load: findItem,
  });
}

/** For good. What is live already stays in the calendar. */
export async function cancelContentItem(
  id: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ContentItemRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'content.cancel',
    input: { id, expectedRevision },
    run: async (tx) => {
      const locked = await lockItem(tx, id, expectedRevision);
      if ('ok' in locked) return locked;
      const { item } = locked;
      if (!canMoveContent(item.status, 'batal')) return socialRefusal('content_move_unavailable');
      await tx
        .update(contentItems)
        .set({ status: 'batal', revision: item.revision + 1, updatedAt: new Date() })
        .where(eq(contentItems.id, item.id));
      await writeAudit(tx, { actor, action: 'content.cancel', entityType: 'content', entityId: item.id, fields: ['status'] });
      return { entityId: item.id };
    },
    load: findItem,
  });
}

/* ------------------------------------------------------- client approval */

const linkExpiry = (now: Date) => endOfDayJakarta(shiftDate(todayJakarta(now), { days: LINK_DAYS }));

/** Empty once the client was anonymized. */
const snapshotItems = (link: ReviewLinkRow): ContentSnapshotItem[] => (link.snapshotJson as Partial<ContentSnapshot>).items ?? [];

/** By date, and what has no date last. */
function bySchedule(a: ContentItemRow, b: ContentItemRow): number {
  const key = ({ plannedOn, plannedTime, title }: ContentItemRow) => [plannedOn ?? '9999', plannedTime ?? '99', title].join(' ');
  return key(a) < key(b) ? -1 : 1;
}

/**
 * Sends 1 to 40 items of one client in one link. Items that wait in an earlier link move to this one; an
 * earlier link with nothing left to answer is closed, unless the client has answered a part of it.
 * `rawToken` comes with the first answer only.
 */
export async function requestContentReview(
  input: ContentReviewRequest,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ linkId: string; rawToken: string | null }>> {
  const itemIds = [...new Set(input.itemIds.map(storedId))].sort();
  if (itemIds.length < 1 || itemIds.length > MAX_CONTENT_PER_LINK) throw new RangeError('Expected 1 to 40 items.');
  let rawToken: string | null = null;
  const result = await runMutation({
    actor,
    operationId,
    kind: 'content.request_review',
    input: { clientId: input.clientId, itemIds },
    run: async (tx) => {
      const client = await lockEditableClient(tx, input.clientId);
      if ('ok' in client) return client;
      if (!itemIds.every(isUuid)) return socialRefusal('content_not_found');
      const chosen = inArray(contentItems.id, itemIds);
      // Before locking: the items of another client belong under the lock of that one.
      const owners = await tx.select({ clientId: contentItems.clientId }).from(contentItems).where(chosen);
      if (owners.some(({ clientId }) => clientId !== client.id)) return socialRefusal('mixed_clients');
      const items = await tx.select().from(contentItems).where(chosen).orderBy(asc(contentItems.id)).for('no key update');
      if (items.length !== itemIds.length) return socialRefusal('content_not_found');
      if (!items.every(({ status }) => status === 'menunggu_klien' || canMoveContent(status, 'menunggu_klien'))) {
        return socialRefusal('content_not_ready');
      }

      const now = new Date();
      const today = todayJakarta(now);
      const snapshot: ContentSnapshot = {
        clientName: client.billingName ?? client.name,
        sentOn: today,
        items: [...items]
          .sort(bySchedule)
          .map(({ id, reviewRevision, channel, format, title, caption, assetUrl, plannedOn }) => ({
            id,
            reviewRevision,
            channel,
            format,
            title,
            caption,
            assetUrl,
            plannedOn,
          })),
      };
      const link = await createReviewLink(tx, {
        kind: 'content',
        targetId: client.id,
        clientId: client.id,
        locale: client.locale,
        snapshot,
        expiresAt: linkExpiry(now),
        actor,
      });
      rawToken = link.rawToken;
      await tx
        .update(contentItems)
        .set({ status: 'menunggu_klien', reviewLinkId: link.linkId, revision: sql`${contentItems.revision} + 1`, updatedAt: now })
        .where(chosen);
      const earlier = items.flatMap(({ status, reviewLinkId }) => (status === 'menunggu_klien' && reviewLinkId ? [reviewLinkId] : []));
      await closeEmptyLinks(tx, [...new Set(earlier)], actor);
      for (const { id } of items) {
        await writeAudit(tx, { actor, action: 'content.request_review', entityType: 'content', entityId: id, fields: ['status'] });
      }
      await recordClientActivity(tx, client.id, today);
      return { entityId: link.linkId };
    },
    load: async (_tx, linkId) => ({ linkId }),
  });
  if (!result.ok) return result;
  return { ...result, value: { ...result.value, rawToken: result.replayed ? null : rawToken } };
}

/** The caller holds the client and has moved the items already. */
async function closeEmptyLinks(tx: BusinessTx, linkIds: string[], actor: Actor): Promise<void> {
  if (linkIds.length === 0) return;
  const now = new Date();
  const waiting = tx
    .select({ id: contentItems.id })
    .from(contentItems)
    .where(and(eq(contentItems.reviewLinkId, reviewLinks.id), eq(contentItems.status, 'menunggu_klien')));
  const answered = tx.select({ id: reviewDecisions.id }).from(reviewDecisions).where(eq(reviewDecisions.linkId, reviewLinks.id));
  const closed = await tx
    .update(reviewLinks)
    .set({ revokedAt: sql`coalesce(${reviewLinks.revokedAt}, ${now.toISOString()}::timestamptz)`, revokeReason: 'diganti', updatedAt: now })
    .where(and(inArray(reviewLinks.id, linkIds), notExists(waiting), notExists(answered)))
    .returning({ id: reviewLinks.id });
  for (const { id } of closed) {
    await writeAudit(tx, { actor, action: 'review_link.revoke', entityType: 'review_link', entityId: id });
  }
}

/** An answer per item, each only for the text and the date that the client has read in this link. */
export const contentReview: ReviewKindRules = {
  itemRefs: (link) => snapshotItems(link).map(({ id }) => id),
  accepts: ({ decision, payload }) => decision !== 'tolak' && payload === null,
  lock: async (tx, { link, client, actor }) => {
    const shown = new Map(snapshotItems(link).map(({ id, reviewRevision }) => [id, reviewRevision]));
    const items = await tx
      .select()
      .from(contentItems)
      .where(and(inArray(contentItems.id, [...shown.keys()]), eq(contentItems.clientId, client.id)))
      .orderBy(asc(contentItems.id))
      .for('no key update');
    const waiting = new Map(
      items
        .filter(
          (item) =>
            item.status === 'menunggu_klien' && item.reviewLinkId === link.id && item.reviewRevision === shown.get(item.id),
        )
        .map((item) => [item.id, item]),
    );
    return {
      isOpen: (itemRef) => waiting.has(itemRef),
      apply: async ({ itemRef, decision, note }, decidedAt) => {
        const item = waiting.get(itemRef)!;
        const isApproved = decision === 'setuju';
        await tx
          .update(contentItems)
          .set({
            status: isApproved ? 'disetujui' : 'dikerjakan',
            clientNote: note,
            revision: item.revision + 1,
            updatedAt: decidedAt,
          })
          .where(eq(contentItems.id, item.id));
        await writeAudit(tx, {
          actor,
          action: isApproved ? 'content.approve' : 'content.request_revision',
          entityType: 'content',
          entityId: item.id,
          fields: ['status', 'clientNote'],
        });
        await recordClientActivity(tx, client.id, todayJakarta(decidedAt));
      },
      renewUntil: (now) => (waiting.size > 0 ? linkExpiry(now) : socialRefusal('content_not_waiting')),
    };
  },
};
