/**
 * Guards for state-changing Command Center API calls (OWASP A01/A05/A06).
 * The session cookie is SameSite=Lax; mutations additionally require a same-origin request so a
 * cross-site page cannot drive a logged-in editor's browser.
 */

export function isSameOriginMutation(request: Request): boolean {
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
  if (process.env.COMMAND_CENTER_URL) {
    try {
      allowed.add(new URL(process.env.COMMAND_CENTER_URL).origin);
    } catch {
      // Ignore a malformed env value; the request origin is still accepted.
    }
  }
  if (origin) return allowed.has(origin);
  // Browsers send Origin on fetch POST/PATCH; without it, accept only an explicit same-origin fetch.
  return request.headers.get('sec-fetch-site') === 'same-origin';
}

/** Reads a JSON body with a hard size cap, so oversized payloads never reach parsing or the DB. */
export async function readJsonBody(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; value: unknown } | { ok: false; status: 400 | 413; error: string }> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > maxBytes) return { ok: false, status: 413, error: 'Request body is too large.' };
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) {
    return { ok: false, status: 413, error: 'Request body is too large.' };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON.' };
  }
}
