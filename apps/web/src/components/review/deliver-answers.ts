import type { ReviewDecision } from '@colonyhub/content/business';
import type { RecordedAnswer } from '@/lib/review';
import { reviewEndpoint } from './OpenedMark';

/** The limits of the server. */
export const MAX_NAME = 120;
export const MAX_NOTE = 2000;
const ANSWER_LIMIT_MS = 20_000;

export type SentAnswer = { itemRef: string; decision: ReviewDecision; note: string | null; payload?: object };
export type Delivery =
  | {
      kind: 'recorded';
      results: { itemRef: string; status: 'tersimpan' | 'diulang' | 'already_decided' | 'closed' }[];
      /** Every answer to this link that is on record, also those of an earlier visit. */
      recorded: RecordedAnswer[];
    }
  /** Paths such as `name` or `decisions.0.note`. */
  | { kind: 'invalid'; fields: string[] }
  | { kind: 'limited'; seconds: number }
  | { kind: 'closed' | 'refused' | 'unknown' };

/** `unknown` is every case in which the answers may have been stored. Sending the same again is safe. */
export async function deliverAnswers(name: string, decisions: SentAnswer[]): Promise<Delivery> {
  // By hand, because AbortSignal.timeout is missing on phones that are a few years old.
  const waiting = new AbortController();
  const timer = setTimeout(() => waiting.abort(), ANSWER_LIMIT_MS);
  try {
    const response = await fetch(reviewEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, decisions }),
      signal: waiting.signal,
    });
    if (response.status >= 500) return { kind: 'unknown' };
    const body = await response.json();
    if (response.ok) return { kind: 'recorded', results: body.results, recorded: body.recorded };
    if (response.status === 404) return { kind: 'closed' };
    if (response.status === 429) return { kind: 'limited', seconds: Number(body.retryAfterSeconds) || 60 };
    if (response.status === 400) return { kind: 'invalid', fields: body.fields ?? [] };
    return { kind: 'refused' };
  } catch {
    return { kind: 'unknown' };
  } finally {
    clearTimeout(timer);
  }
}
