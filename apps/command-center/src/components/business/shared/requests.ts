import { SEARCH_HEADER } from '@/lib/search-header';

export type Refusal = {
  ok: false;
  /** 0 when no answer arrived. */
  status: number;
  code: string;
  message: string;
  /** Messages by field name, as the form knows them. `_` is the whole form. */
  issues: Record<string, string>;
  correlationId?: string;
};
export type Answer<T> = { ok: true; value: T } | Refusal;

export type Mutation = {
  method: 'POST' | 'PATCH';
  url: string;
  /** Without the operation id, which `createSender` adds. */
  body: Record<string, unknown>;
};

const TIMEOUT_MS = 30_000;

/** The code of the server for an operation id it already stored something else under. */
export const OPERATION_REUSED = 'operation_reused';
/** Of the browser alone: the change is stored, but what the form does after a save went wrong. */
export const SAVED_ONLY = 'saved_only';

export const refusal = (code: string, message: string, more: Partial<Refusal> = {}): Refusal => ({
  ok: false,
  status: 0,
  code,
  message,
  issues: {},
  ...more,
});

/** True when the server may have stored the request all the same: no answer, a server error, or nonsense. */
export const isUnsettled = ({ status, code }: Refusal) => status === 0 || status >= 500 || code === 'unreadable';

/** `crypto.randomUUID` only exists on https and localhost, not on a phone that opens a computer by its address. */
export function newOperationId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/** One request to a business API. It never throws: whatever goes wrong comes back as a refusal. */
export async function askBusiness<T>(
  url: string,
  init: RequestInit,
  { offline, timeoutMs = TIMEOUT_MS }: { offline: string; timeoutMs?: number },
): Promise<Answer<T>> {
  // By hand, because older Safari has no AbortSignal.any.
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, timeoutMs);
  if (init.signal?.aborted) stop();
  init.signal?.addEventListener('abort', stop);
  try {
    const response = await fetch(url, { cache: 'no-store', ...init, signal: controller.signal });
    const answer = await response.json().catch(() => null);
    if (response.ok && answer?.ok) return { ok: true, value: answer.value };
    const { status } = response;
    if (response.ok || !answer?.code) {
      return refusal('unreadable', 'Server tidak menjawab dengan benar. Coba lagi.', { status });
    }
    const issues = Object.entries((answer.issues ?? {}) as Record<string, string>).map(
      ([field, message]) => [field.replace(/^(input|patch)\./, ''), message] as const,
    );
    return refusal(answer.code, answer.error, {
      status,
      issues: Object.fromEntries(issues),
      correlationId: answer.correlationId,
    });
  } catch {
    return refusal('offline', offline);
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', stop);
  }
}

/**
 * Reads from a business API. `filters.q` goes in a header, because addresses end up in access logs.
 * With `body` it asks by POST, for questions that hold personal data.
 */
export function readBusiness<T>(
  url: string,
  { filters = {}, body, signal }: { filters?: Record<string, string>; body?: unknown; signal?: AbortSignal } = {},
): Promise<Answer<T>> {
  const { q, ...others } = filters;
  const query = new URLSearchParams(Object.entries(others).filter(([, value]) => value)).toString();
  return askBusiness<T>(
    query ? `${url}?${query}` : url,
    {
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
      headers: q?.trim() ? { [SEARCH_HEADER]: encodeURIComponent(q.trim()) } : {},
      signal,
    },
    { offline: 'Koneksi terputus. Coba lagi.' },
  );
}

/**
 * Sends changes and takes care of their operation ids, for one form. A success or a clear refusal ends
 * an operation, and what comes next gets a new id.
 *
 * As long as nobody knows whether the server stored a request, sending it again repeats the id, so it
 * cannot be stored twice. A POST repeats it even when the body was corrected in between, and whatever the
 * server says to a later try, until it is stored: the server then either takes the new body, or answers
 * `operation_reused` because the first one did arrive. A PATCH has its revision for that.
 */
export function createSender(): <T>(mutation: Mutation) => Promise<Answer<T>> {
  let open: { target: string; key: string; operationId: string } | null = null;
  return async <T>({ method, url, body }: Mutation) => {
    const target = `${method} ${url}`;
    const key = JSON.stringify([target, body]);
    const isRepeat = open?.key === key || (method === 'POST' && open?.target === target);
    const operationId = open && isRepeat ? open.operationId : newOperationId();
    if (!isRepeat) open = null;
    const answer = await askBusiness<T>(
      url,
      {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, operationId }),
      },
      { offline: 'Koneksi terputus, jadi belum tentu tersimpan. Coba lagi; data tidak akan tercatat dua kali.' },
    );
    if (answer.ok) open = null;
    else if (open || isUnsettled(answer)) open = { target, key, operationId };
    if (answer.ok || answer.code !== OPERATION_REUSED) return answer;
    const message =
      'Isian pertama sudah tersimpan, jadi perubahan setelahnya belum dipakai. Muat ulang halaman, lalu ubah data yang sudah tersimpan itu.';
    return { ...answer, message };
  };
}
