import { PRODUCTION_ORIGIN } from '@colonyhub/content';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reviewUrl } from '@/components/business/proposals/link-maker';
import { getPublicWebUrl } from '../revalidate-web';

afterEach(() => vi.unstubAllEnvs());

describe('getPublicWebUrl', () => {
  it('is what the environment says, without a slash at the end', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('PUBLIC_WEB_URL', ' https://contoh.test/ ');
    expect(getPublicWebUrl()).toBe('https://contoh.test');
  });

  it.each([undefined, '', '  '])('never sends a client to localhost from production (%j)', (value) => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('PUBLIC_WEB_URL', value);
    expect(reviewUrl(getPublicWebUrl(), 'kode')).toBe(`${PRODUCTION_ORIGIN}/review/kode`);
  });

  it('is the local site during development', () => {
    vi.stubEnv('VERCEL_ENV', undefined);
    vi.stubEnv('PUBLIC_WEB_URL', undefined);
    expect(getPublicWebUrl()).toBe('http://localhost:3000');
  });
});
