import type { TestimonialRequest } from '@colonyhub/content/business';
import { refusal, type Answer, type Mutation } from '../shared/requests';

type Link = { linkId: string; rawToken: string | null };
export type NewLink = { linkId: string; rawToken: string };

/** The address for the client. The only place that puts a token together with anything. */
export const reviewUrl = (webUrl: string, rawToken: string) => `${webUrl}/review/${rawToken}`;

export type LinkTarget =
  | { proposalId: string; revision: number }
  | { deliverableId: string; revision: number; reviewPointId: string | null }
  /** Content is chosen in the dialog itself, so it is asked for at the moment of sending. */
  | { chosenContent: () => { clientId: string; itemIds: string[] } }
  | { reportId: string; revision: number }
  | { portfolioId: string; revision: number }
  | { testimonial: TestimonialRequest }
  | { linkId: string };

function requestFor(target: Exclude<LinkTarget, { linkId: string }>): Mutation {
  if ('chosenContent' in target) {
    return { method: 'POST', url: '/api/business/content-items/request-review', body: { input: target.chosenContent() } };
  }
  if ('testimonial' in target) {
    return { method: 'POST', url: '/api/business/testimonials/request', body: { input: target.testimonial } };
  }
  if ('reportId' in target) {
    return { method: 'POST', url: `/api/business/reports/${target.reportId}/share`, body: { expectedRevision: target.revision } };
  }
  if ('portfolioId' in target) {
    return {
      method: 'POST',
      url: `/api/business/portfolio/${target.portfolioId}/request-permission`,
      body: { expectedRevision: target.revision },
    };
  }
  return 'proposalId' in target
    ? {
        method: 'POST',
        url: `/api/business/proposals/${target.proposalId}/send`,
        body: { expectedRevision: target.revision },
      }
    : {
        method: 'POST',
        url: `/api/business/deliverables/${target.deliverableId}/request-review`,
        body: { expectedRevision: target.revision, reviewPointId: target.reviewPointId },
      };
}

/**
 * Sends a proposal, a deliverable or content, or replaces the link of one that was sent, until there is a link to
 * show. Call what it returns again after a refusal.
 *
 * The server gives a token once. When that answer gets lost, asking again only brings the id of the
 * link, so this goes on to replace the link that nobody has seen. It never sends anything twice: the
 * sender repeats its operation id as long as the outcome is unknown.
 */
export function createLinkMaker(
  send: <T>(mutation: Mutation) => Promise<Answer<T> | null>,
  target: LinkTarget,
): () => Promise<Answer<NewLink> | null> {
  let linkId = 'linkId' in target ? target.linkId : null;
  const replaceLink = () => send<Link>({ method: 'POST', url: `/api/business/review-links/${linkId}/reissue`, body: {} });

  return async () => {
    let answer: Answer<Link> | null;
    if (linkId === null && !('linkId' in target)) {
      answer = await send<Link>(requestFor(target));
      if (answer?.ok) linkId = answer.value.linkId;
    } else {
      answer = await replaceLink();
    }
    // Stored by an earlier try, so without its token. A new operation makes one for sure.
    for (let tries = 0; answer?.ok && answer.value.rawToken === null && tries < 2; tries++) answer = await replaceLink();
    if (!answer?.ok) return answer;
    const { rawToken } = answer.value;
    return rawToken === null
      ? refusal('no_token', 'Tautannya belum bisa ditampilkan. Coba lagi.')
      : { ok: true, value: { linkId: answer.value.linkId, rawToken } };
  };
}
