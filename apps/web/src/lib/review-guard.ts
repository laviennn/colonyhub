import { consumeRateLimit, getClientIp, hashToken } from '@colonyhub/db';

/** Room for 40 answers with the longest note each. */
export const MAX_REVIEW_BODY_BYTES = 384 * 1024;

const WINDOW_SECONDS = 10 * 60;
/** Counted apart, so that telling us that the page was opened can never use up the room for an answer. */
const LIMITS = { answer: { link: 30, ip: 60 }, open: { link: 10, ip: 60 } } as const;

/** Every request counts, also one that is refused later. The rows hold hashes, never a token or an address. */
export async function reviewRateLimit(
  purpose: keyof typeof LIMITS,
  request: Request,
  token: string,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const { link, ip } = LIMITS[purpose];
  const byIp = await consumeRateLimit(`review-${purpose}:ip:${hashToken(getClientIp(request))}`, ip, WINDOW_SECONDS);
  // Without a second row, so that made-up tokens cannot fill the table faster than this.
  if (!byIp.allowed) return byIp;
  return consumeRateLimit(`review-${purpose}:link:${hashToken(token)}`, link, WINDOW_SECONDS);
}

const PREVIEW_AGENTS =
  /bot\b|crawl|spider|preview|facebookexternalhit|facebookcatalog|meta-external|^whatsapp|skypeuri|embedly/i;

/**
 * Programs that open a link to show or scan it. Those of Telegram and Slack are called a bot; the bare name
 * of such an app is not enough, because the browser inside it has that too, with a person in front of it.
 */
export function isLinkPreview(request: Request): boolean {
  const purpose = request.headers.get('sec-purpose') ?? request.headers.get('purpose') ?? '';
  return /prefetch|prerender/i.test(purpose) || PREVIEW_AGENTS.test(request.headers.get('user-agent') ?? '');
}
