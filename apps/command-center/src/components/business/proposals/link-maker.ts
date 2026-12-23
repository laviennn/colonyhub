import { refusal, type Answer, type Mutation } from '../shared/requests';

type Link = { linkId: string; rawToken: string | null };
export type NewLink = { linkId: string; rawToken: string };

/** The address for the client. The only place that puts a token together with anything. */
export const reviewUrl = (webUrl: string, rawToken: string) => `${webUrl}/review/${rawToken}`;

/**
 * Sends a proposal, or replaces the link of one that was sent, until there is a link to show. Call what
 * it returns again after a refusal.
 *
 * The server gives a token once. When that answer gets lost, asking again only brings the id of the
 * link, so this goes on to replace the link that nobody has seen. It never sends a proposal twice: the
 * sender repeats its operation id as long as the outcome is unknown.
 */
export function createLinkMaker(
  send: <T>(mutation: Mutation) => Promise<Answer<T> | null>,
  target: { proposalId: string; revision: number } | { linkId: string },
): () => Promise<Answer<NewLink> | null> {
  let linkId = 'linkId' in target ? target.linkId : null;
  const replaceLink = () => send<Link>({ method: 'POST', url: `/api/business/review-links/${linkId}/reissue`, body: {} });

  return async () => {
    let answer: Answer<Link> | null;
    if (linkId === null && 'proposalId' in target) {
      const { proposalId, revision } = target;
      const url = `/api/business/proposals/${proposalId}/send`;
      answer = await send<Link>({ method: 'POST', url, body: { expectedRevision: revision } });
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
