import type { Mailer } from '@colonyhub/db';

const ENDPOINT = 'https://api.resend.com/emails';
/** A daily job gets 8 seconds and stops starting emails after 4. */
const TIMEOUT_MS = 3_000;

/** Null without RESEND_API_KEY or DIGEST_FROM: then nothing is sent, and that is no failure. */
export function getMailer(): Mailer | null {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.DIGEST_FROM?.trim();
  if (!key || !from) return null;
  return {
    async send({ to, subject, text, html, idempotencyKey }) {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          // Resend remembers it for 24 hours, longer than the day of a digest.
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = (await response.json().catch(() => ({}))) as { id?: unknown; name?: unknown };
      // An earlier attempt was accepted, and the list has changed since. That email counts.
      if (response.status === 409 && body.name === 'invalid_idempotent_request') return { id: 'accepted-earlier' };
      if (!response.ok || typeof body.id !== 'string') {
        // Without the answer, which can hold the address.
        throw Object.assign(new Error('The email service refused the digest.'), { name: `MailerError${response.status}` });
      }
      return { id: body.id };
    },
  };
}

/** The address of the Command Center itself, for links in emails. */
export function getAdminUrl(): string {
  const configured = process.env.COMMAND_CENTER_URL?.trim().replace(/\/+$/, '');
  return configured || (process.env.VERCEL_ENV === 'production' ? 'https://admin.colonyhub.id' : 'http://localhost:3001');
}
