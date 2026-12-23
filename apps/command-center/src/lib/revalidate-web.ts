import { PRODUCTION_ORIGIN } from '@colonyhub/content';


const DEFAULT_DEV_REVALIDATE_SECRET = 'colonyhub-dev-revalidate-secret';

export function getPublicWebUrl(): string {
  const configured = process.env.PUBLIC_WEB_URL?.trim().replace(/\/+$/, '');
  // Clients get links with this in it, so a forgotten setting must not lead them to localhost.
  return configured || (process.env.VERCEL_ENV === 'production' ? PRODUCTION_ORIGIN : 'http://localhost:3000');
}

export async function revalidatePublicWeb(
  paths: string[],
  options?: { layout?: boolean },
): Promise<{
  ok: boolean;
  revalidated?: string[];
}> {
  const webUrl = getPublicWebUrl();
  const configured = process.env.REVALIDATION_SECRET?.trim();
  // Never send the public dev default from a production deployment (OWASP A02).
  if (process.env.VERCEL_ENV === 'production' && (!configured || configured === DEFAULT_DEV_REVALIDATE_SECRET)) {
    console.error('[revalidate-web] REVALIDATION_SECRET is not configured for production');
    return { ok: false };
  }
  const secret = configured || DEFAULT_DEV_REVALIDATE_SECRET;

  try {
    const res = await fetch(`${webUrl}/api/revalidate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-revalidation-secret': secret,
      },
      body: JSON.stringify({ paths, layout: Boolean(options?.layout) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { ok: false };
    }
    const data = (await res.json().catch(() => ({}))) as { revalidated?: string[] };
    return { ok: true, revalidated: data.revalidated };
  } catch {
    return { ok: false };
  }
}
