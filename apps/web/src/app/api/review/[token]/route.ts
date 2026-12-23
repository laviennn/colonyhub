import { NextResponse } from 'next/server';
import { reviewSubmissionSchema } from '@colonyhub/content/business';
import {
  errorName,
  getReviewByToken,
  isBusinessSuiteEnabled,
  isSameOriginRequest,
  markReviewOpened,
  readJsonBody,
  submitReviewDecisions,
} from '@colonyhub/db';
import { recordedAnswer } from '@/lib/review';
import { isLinkPreview, MAX_REVIEW_BODY_BYTES, reviewRateLimit } from '@/lib/review-guard';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ token: string }> };

const refuse = (status: number, code: string, extra: object = {}, headers?: HeadersInit) =>
  NextResponse.json({ ok: false, code, ...extra }, { status, headers });

/** The same for an unknown link and for one that is closed, as on the page. */
const closed = () => refuse(404, 'closed');

/**
 * Two requests of the review page: the answer of the client, as `reviewSubmissionSchema` describes it,
 * and `{ "opened": true }`, once a person has the page in front of them.
 */
export async function POST(request: Request, { params }: Context) {
  if (!isBusinessSuiteEnabled()) return closed();
  if (!isSameOriginRequest(request)) return refuse(403, 'cross_origin');
  const { token } = await params;
  try {
    const body = await readJsonBody(request, MAX_REVIEW_BODY_BYTES);
    const isOpening = body.ok && (body.value as { opened?: unknown } | null)?.opened === true;
    const rate = await reviewRateLimit(isOpening ? 'open' : 'answer', request, token);
    if (!rate.allowed) {
      const { retryAfterSeconds } = rate;
      return refuse(429, 'rate_limited', { retryAfterSeconds }, { 'Retry-After': `${retryAfterSeconds}` });
    }
    if (isOpening) {
      if (!isLinkPreview(request)) await markReviewOpened(token);
      return new NextResponse(null, { status: 204 });
    }
    if (!body.ok) return refuse(body.status, body.status === 413 ? 'too_large' : 'invalid');
    return await answer(token, body.value);
  } catch (error) {
    // Neither the address nor the message, which can quote what a client typed.
    console.error(`[review] ${JSON.stringify({ event: 'request_failed', name: errorName(error) })}`);
    return refuse(503, 'unavailable');
  }
}

/** Nothing to read here. With the switch off there is no API at all, for any method that reads. */
export function GET() {
  return isBusinessSuiteEnabled() ? refuse(405, 'method_not_allowed', {}, { Allow: 'POST' }) : closed();
}

async function answer(rawToken: string, body: unknown) {
  const parsed = reviewSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    // Paths such as `name` or `decisions.0.note`. The page has its own words for them.
    return refuse(400, 'invalid', { fields: [...new Set(parsed.error.issues.map(({ path }) => path.join('.')))] });
  }
  const { name, decisions } = parsed.data;
  const result = await submitReviewDecisions({ rawToken, name, decisions });
  if (!result.ok) return result.reason === 'invalid' ? refuse(400, 'invalid', { fields: [] }) : closed();
  if (result.results.every(({ status }) => status === 'closed')) return closed();
  const review = await getReviewByToken(rawToken);
  const recorded = review?.decisions.map((decision) => recordedAnswer(decision, review.link.locale)) ?? [];
  return NextResponse.json({ ok: true, results: result.results, recorded });
}
