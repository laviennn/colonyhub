/**
 * What both apps check about a request before they act on it (OWASP A01/A05/A06).
 */

/**
 * Whether a page of this app itself sent the request, so that a page of another site cannot send it for
 * someone. `alsoAllowed` is one more address of this app; a malformed one is ignored.
 */
export function isSameOriginRequest(request: Request, alsoAllowed?: string): boolean {
  const origin = request.headers.get('origin');
  const url = new URL(request.url);
  const allowed = new Set([url.origin]);
  // `next start` may report request.url as localhost while the browser used 127.0.0.1 or a proxy
  // host, so also accept the Host the request was sent to. A cross-site page cannot change Host.
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (host) {
    const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || url.protocol.replace(':', '');
    allowed.add(`${proto}://${host}`);
  }
  if (alsoAllowed && URL.canParse(alsoAllowed)) allowed.add(new URL(alsoAllowed).origin);
  if (origin) return allowed.has(origin);
  // Browsers send Origin on fetch POST/PATCH; without it, accept only an explicit same-origin fetch.
  return request.headers.get('sec-fetch-site') === 'same-origin';
}

/** The address of the visitor. Vercel overwrites these headers, so a visitor cannot choose them there. */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || '127.0.0.1';
}

/** Reads a body up to a hard size cap and stops there. Null means the body is larger. */
export async function readBodyBytes(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(request.headers.get('content-length') ?? '0') > maxBytes) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Reads a JSON body with a hard size cap, so oversized payloads never reach parsing or the DB. */
export async function readJsonBody(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; value: unknown } | { ok: false; status: 400 | 413; error: string }> {
  const bytes = await readBodyBytes(request, maxBytes);
  if (!bytes) return { ok: false, status: 413, error: 'Request body is too large.' };
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON.' };
  }
}
