import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileStoreUnavailableError, getFileStore, type FileStore } from '@/lib/file-store';

/** The real Blob SDK with a fake network, because which store it picks is up to the SDK. */
const PATHNAME = '2026/0b9f2f0e-7a39-4c1e-9a57-0f3f0c9b1a11.jpg';
const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);

const network = vi.fn<typeof fetch>();
/** Every store id and credential that left this process. */
const contacted = () =>
  network.mock.calls.map(([url, init]) => {
    const headers = new Headers(init?.headers);
    return `${url} ${headers.get('x-vercel-blob-store-id')} ${headers.get('authorization')}`;
  });

const OPERATIONS: [string, (store: FileStore, kind: 'private' | 'public') => Promise<unknown>][] = [
  ['put', (store, kind) => store.put({ store: kind, pathname: PATHNAME, bytes: BYTES, contentType: 'image/jpeg' })],
  ['read', (store, kind) => store.read(PATHNAME, kind)],
  ['remove', (store, kind) => store.remove(kind, PATHNAME)],
];

function oidcToken(): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'none' })}.${part({ exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;
}

beforeEach(() => {
  network.mockImplementation(async () =>
    Response.json({ url: 'https://contoh.test/a', pathname: PATHNAME }, { headers: { 'content-type': 'image/jpeg' } }),
  );
  vi.stubGlobal('fetch', network);
  vi.stubEnv('VERCEL_BLOB_RETRIES', '0');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  network.mockReset();
});

describe.each(OPERATIONS)('%s', (_name, run) => {
  it.each(['private', 'public'] as const)('uses the token of the %s store', async (kind) => {
    vi.stubEnv('BLOB_PRIVATE_READ_WRITE_TOKEN', 'vercel_blob_rw_PRIVAT_rahasia1');
    vi.stubEnv('BLOB_PUBLIC_READ_WRITE_TOKEN', 'vercel_blob_rw_PUBLIK_rahasia2');
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'vercel_blob_rw_LAIN_rahasia3');
    await run(getFileStore(), kind);
    expect(contacted()).toHaveLength(1);
    expect(contacted()[0]).toContain(kind === 'private' ? 'vercel_blob_rw_PRIVAT' : 'vercel_blob_rw_PUBLIK');
    expect(contacted()[0]).not.toContain('LAIN');
  });

  it('uses the store id with an OIDC token', async () => {
    vi.stubEnv('BLOB_PRIVATE_STORE_ID', 'store_PRIVAT');
    vi.stubEnv('BLOB_STORE_ID', 'store_LAIN');
    vi.stubEnv('VERCEL_OIDC_TOKEN', oidcToken());
    await run(getFileStore(), 'private');
    expect(contacted()).toHaveLength(1);
    // For a read, the store is in the address instead of a header.
    expect(contacted()[0]).toMatch(/PRIVAT/i);
    expect(contacted()[0]).not.toMatch(/LAIN/i);
  });

  it.each([
    ['no OIDC token', undefined],
    ['an unreadable OIDC token', 'rusak'],
    ['a good OIDC token', oidcToken()],
  ])('refuses a store id next to the token of another store, with %s', async (_case, token) => {
    vi.stubEnv('BLOB_PRIVATE_STORE_ID', 'store_PRIVAT');
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'vercel_blob_rw_LAIN_rahasia');
    vi.stubEnv('VERCEL_OIDC_TOKEN', token);
    await expect((async () => run(getFileStore(), 'private'))()).rejects.toBeInstanceOf(FileStoreUnavailableError);

    // Also when the other store is configured properly, so that the file store as a whole exists.
    vi.stubEnv('BLOB_PUBLIC_READ_WRITE_TOKEN', 'vercel_blob_rw_PUBLIK_rahasia');
    await expect((async () => run(getFileStore(), 'private'))()).rejects.toBeInstanceOf(FileStoreUnavailableError);
    expect(contacted()).toEqual([]);
  });

  it('contacts nobody with a store id and no way to sign in', async () => {
    vi.stubEnv('BLOB_PRIVATE_STORE_ID', 'store_PRIVAT');
    vi.stubEnv('VERCEL_OIDC_TOKEN', undefined);
    await expect((async () => run(getFileStore(), 'private'))()).rejects.toThrow();
    expect(contacted()).toEqual([]);
  });

  it('treats a blank variable as missing instead of using the default store', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('BLOB_PRIVATE_STORE_ID', '  ');
    vi.stubEnv('BLOB_STORE_ID', 'store_LAIN');
    vi.stubEnv('VERCEL_OIDC_TOKEN', oidcToken());
    await expect((async () => run(getFileStore(), 'private'))()).rejects.toBeInstanceOf(FileStoreUnavailableError);
    expect(contacted()).toEqual([]);
  });
});

describe('a Blob that stops answering', () => {
  beforeEach(() => {
    vi.stubEnv('BLOB_PRIVATE_READ_WRITE_TOKEN', 'vercel_blob_rw_PRIVAT_rahasia');
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(50));
  });
  const aborted = (signal: AbortSignal | null | undefined) =>
    new Promise<never>((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));

  it('ends a read that gets no answer', async () => {
    network.mockImplementation((_url, init) => aborted(init?.signal));
    await expect(getFileStore().read(PATHNAME)).rejects.toThrow(/timeout/i);
  }, 2_000);

  it('ends a read that stops halfway, before any of it is passed on', async () => {
    network.mockImplementation(async (_url, init) => {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(BYTES);
          aborted(init?.signal).catch((reason) => controller.error(reason));
        },
      });
      return new Response(body, { headers: { 'content-type': 'image/jpeg' } });
    });
    await expect(getFileStore().read(PATHNAME)).rejects.toThrow(/timeout/i);
  }, 2_000);
});

it('runs without Blob credentials from the environment it was started in', () => {
  expect(Object.keys(process.env).filter((name) => /BLOB_|^VERCEL_OIDC/.test(name) && name !== 'VERCEL_BLOB_RETRIES')).toEqual([]);
});
