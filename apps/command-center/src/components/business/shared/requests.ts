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

async function ask<T>(url: string, init: RequestInit, offline: string): Promise<Answer<T>> {
  const refuse = (status: number, code: string, message: string, more: Partial<Refusal> = {}): Refusal => ({
    ok: false,
    status,
    code,
    message,
    issues: {},
    ...more,
  });
  let response: Response;
  try {
    response = await fetch(url, { cache: 'no-store', ...init });
  } catch {
    return refuse(0, 'offline', offline);
  }
  const answer = await response.json().catch(() => null);
  if (response.ok && answer?.ok) return { ok: true, value: answer.value };
  const issues = Object.entries((answer?.issues ?? {}) as Record<string, string>).map(
    ([field, message]) => [field.replace(/^(input|patch)\./, ''), message] as const,
  );
  return refuse(response.status, answer?.code ?? 'unexpected', answer?.error ?? 'Server tidak menjawab dengan benar. Coba lagi.', {
    issues: Object.fromEntries(issues),
    correlationId: answer?.correlationId,
  });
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
  const query = new URLSearchParams(Object.entries(others).filter(([, value]) => value));
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  return ask<T>(
    query.size > 0 ? `${url}?${query}` : url,
    {
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
      headers: q?.trim() ? { [SEARCH_HEADER]: encodeURIComponent(q.trim()) } : {},
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    },
    'Koneksi terputus. Coba lagi.',
  );
}

/**
 * Sends changes and takes care of their operation ids. Sending the same thing again after a failure
 * repeats the id, so it cannot be stored twice. Anything else, also the next save, gets a new one.
 */
export function createSender(): <T>(mutation: Mutation) => Promise<Answer<T>> {
  let unfinished: { key: string; operationId: string } | null = null;
  return async <T>({ method, url, body }: Mutation) => {
    const key = JSON.stringify([method, url, body]);
    if (unfinished?.key !== key) unfinished = { key, operationId: crypto.randomUUID() };
    const answer = await ask<T>(
      url,
      {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, operationId: unfinished.operationId }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
      'Koneksi terputus, jadi belum tentu tersimpan. Coba lagi; data tidak akan tercatat dua kali.',
    );
    if (answer.ok) unfinished = null;
    return answer;
  };
}
