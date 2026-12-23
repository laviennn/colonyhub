import crypto from 'node:crypto';
import { CC_URL } from './settings';

export const SESSION_COOKIE = 'colonyhub_cc_session';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ApiAnswer = { status: number; body: any };
type Options = { body?: unknown; raw?: string; headers?: Record<string, string> };

/**
 * Calls the Command Center as the app itself does, with the session of one account or without any. It
 * uses fetch, because the errors of Playwright's own client list every header, the session included.
 */
export class Api {
  constructor(private token?: string) {}

  /** Keeps the session of a successful sign-in for the calls that follow. */
  async signIn(email: string, password: string): Promise<void> {
    const response = await this.request('POST', '/api/auth/login', { body: { email, password } });
    const cookie = response.headers.getSetCookie().find((entry) => entry.startsWith(`${SESSION_COOKIE}=`));
    if (!response.ok || !cookie) throw new Error(`Signing in as ${email} failed with ${response.status}.`);
    this.token = cookie.slice(SESSION_COOKIE.length + 1).split(';')[0]!;
  }

  get sessionToken(): string {
    if (!this.token) throw new Error('Nobody is signed in.');
    return this.token;
  }

  async send(method: string, path: string, options: Options = {}): Promise<ApiAnswer> {
    const response = await this.request(method, path, options);
    return { status: response.status, body: await response.json().catch(() => null) };
  }

  get = (path: string, headers?: Record<string, string>) => this.send('GET', path, { headers });

  /** A new record: `{ operationId, input }`. */
  create = (path: string, input: unknown, operationId: string = crypto.randomUUID()) =>
    this.send('POST', path, { body: { operationId, input } });

  /** A change: `{ operationId, expectedRevision, patch }`. */
  change = (path: string, expectedRevision: number, patch: unknown, operationId: string = crypto.randomUUID()) =>
    this.send('PATCH', path, { body: { operationId, expectedRevision, patch } });

  /** Stores a small PDF as a proof of an expense, and gives its id. */
  async uploadProof(): Promise<string> {
    const response = await this.request('POST', '/api/business/files/upload/pengeluaran', {
      raw: '%PDF-1.4\n%contoh\n',
      headers: { 'content-type': 'application/pdf', 'x-file-name': 'bukti.pdf', 'x-operation-id': crypto.randomUUID() },
    });
    if (response.status !== 201) throw new Error(`Uploading a proof failed with ${response.status}.`);
    return (await response.json()).value.id;
  }

  private async request(method: string, path: string, { body, raw, headers }: Options): Promise<Response> {
    try {
      return await fetch(`${CC_URL}${path}`, {
        method,
        redirect: 'manual',
        headers: {
          ...(this.token ? { cookie: `${SESSION_COOKIE}=${this.token}` } : {}),
          // A browser adds this one by itself to everything but a read.
          ...(method === 'GET' ? {} : { origin: CC_URL }),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
        body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      });
    } catch {
      throw new Error(`${method} ${path} got no answer from the Command Center.`);
    }
  }
}
