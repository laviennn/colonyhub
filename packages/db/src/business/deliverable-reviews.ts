import { eq } from 'drizzle-orm';
import {
  endOfDayJakarta,
  MAIN_ITEM,
  OPEN_PROJECT_STATUSES,
  PROJECT_MESSAGES,
  shiftDate,
  todayJakarta,
  type DeliverableSnapshot,
  type ProjectRefusalCode,
  type ProjectStatus,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { conflict, invalid, NOT_FOUND, recordClientActivity, storedId } from './client-lock';
import { lockItem, lockOpenProject } from './projects';
import { createReviewLink, replaceReviewLinks, type ReviewKindRules } from './review-links';
import { runMutation, writeAudit, type Actor, type MutationResult } from './runtime';
import { clientProjects, projectDeliverables, projectReviewPoints } from './schema';

/* A client approves a deliverable or asks for a revision. projects.ts closes the link when it changes. */

const REVIEW_DAYS = 14;
const lastMoment = (now: Date) => endOfDayJakarta(shiftDate(todayJakarta(now), { days: REVIEW_DAYS }));
const refusal = (code: ProjectRefusalCode) => invalid(code, PROJECT_MESSAGES[code]);

/**
 * Asks the client to look at a result. `rawToken` is in this answer only, as with `sendProposal`: a retry
 * gets null and makes the link again with `reissueReviewLink`.
 */
export async function requestDeliverableReview(
  input: { deliverableId: string; reviewPointId: string | null; expectedRevision: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ linkId: string; rawToken: string | null }>> {
  const { deliverableId, expectedRevision } = input;
  const reviewPointId = storedId(input.reviewPointId);
  let rawToken: string | null = null;
  const result = await runMutation({
    actor,
    operationId,
    kind: 'deliverable.request_review',
    input: { deliverableId, reviewPointId, expectedRevision },
    run: async (tx) => {
      const [found] = isUuid(deliverableId)
        ? await tx
            .select({ projectId: projectDeliverables.projectId })
            .from(projectDeliverables)
            .where(eq(projectDeliverables.id, deliverableId))
        : [];
      if (!found) return NOT_FOUND;
      const locked = await lockOpenProject(tx, found.projectId);
      if ('ok' in locked) return locked;
      const { client, project } = locked;
      const item = await lockItem(tx, projectDeliverables, project.id, deliverableId);
      if (!item) return NOT_FOUND;
      if (item.revision !== expectedRevision) return conflict(item.revision);
      if (item.status === 'review') return refusal('review_pending');
      if (item.status === 'selesai') return refusal('deliverable_finished');
      if (!item.linkUrl) return refusal('result_link_required');
      const point = reviewPointId === null ? null : await lockItem(tx, projectReviewPoints, project.id, reviewPointId);
      if (reviewPointId !== null && !point) return refusal('review_point_not_found');

      const now = new Date();
      const today = todayJakarta(now);
      await tx
        .update(projectDeliverables)
        .set({ status: 'review', revision: item.revision + 1, updatedAt: now })
        .where(eq(projectDeliverables.id, item.id));
      await replaceReviewLinks(tx, { kind: 'deliverable', targetId: item.id }, actor);
      const snapshot: DeliverableSnapshot = {
        clientName: client.name,
        projectName: project.name,
        title: item.title,
        linkUrl: item.linkUrl,
        sentOn: today,
      };
      const link = await createReviewLink(tx, {
        kind: 'deliverable',
        targetId: item.id,
        clientId: client.id,
        locale: client.locale,
        snapshot,
        expiresAt: lastMoment(now),
        actor,
      });
      rawToken = link.rawToken;
      if (point) {
        await tx
          .update(projectReviewPoints)
          .set({ reviewLinkId: link.linkId, revision: point.revision + 1, updatedAt: now })
          .where(eq(projectReviewPoints.id, point.id));
      }
      await recordClientActivity(tx, client.id, today);
      await writeAudit(tx, {
        actor,
        action: 'deliverable.request_review',
        entityType: 'deliverable',
        entityId: item.id,
        fields: ['status'],
      });
      return { entityId: link.linkId };
    },
    load: async (_tx, linkId) => ({ linkId }),
  });
  if (!result.ok) return result;
  return { ...result, value: { ...result.value, rawToken: result.replayed ? null : rawToken } };
}

/** One in `review` always has a link that was not replaced, so an answer needs no check against the snapshot. */
export const deliverableReview: ReviewKindRules = {
  itemRefs: () => [MAIN_ITEM],
  accepts: ({ decision, payload }) => decision !== 'tolak' && payload === null,
  lock: async (tx, { link, client, actor }) => {
    const [found] = await tx
      .select({ projectId: projectDeliverables.projectId })
      .from(projectDeliverables)
      .where(eq(projectDeliverables.id, link.targetId));
    if (!found) return null;
    const [project] = await tx
      .select()
      .from(clientProjects)
      .where(eq(clientProjects.id, found.projectId))
      .for('no key update');
    if (!project || project.clientId !== client.id) return null;
    const item = await lockItem(tx, projectDeliverables, project.id, link.targetId);
    if (!item) return null;
    const isWaiting =
      item.status === 'review' && (OPEN_PROJECT_STATUSES as readonly ProjectStatus[]).includes(project.status);
    return {
      isOpen: () => isWaiting,
      apply: async ({ decision, note }, decidedAt) => {
        const isApproved = decision === 'setuju';
        await tx
          .update(projectDeliverables)
          .set({
            status: isApproved ? 'selesai' : 'dikerjakan',
            clientNote: isApproved ? null : note,
            revision: item.revision + 1,
            updatedAt: decidedAt,
          })
          .where(eq(projectDeliverables.id, item.id));
        await writeAudit(tx, {
          actor,
          action: isApproved ? 'deliverable.approve' : 'deliverable.request_revision',
          entityType: 'deliverable',
          entityId: item.id,
          fields: ['status', 'clientNote'],
        });
        await recordClientActivity(tx, client.id, todayJakarta(decidedAt));
      },
      renewUntil: (now) => (isWaiting ? lastMoment(now) : refusal('deliverable_not_waiting')),
    };
  },
};
