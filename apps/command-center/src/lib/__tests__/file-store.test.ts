import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileStoreUnavailableError, getFileStore } from '@/lib/file-store';

const blob = vi.hoisted(() => ({ put: vi.fn(), get: vi.fn(), del: vi.fn() }));
vi.mock('@vercel/blob', () => blob);

const PATHNAME = '2026/0b9f2f0e-7a39-4c1e-9a57-0f3f0c9b1a11.jpg';
const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
const JPEG = { pathname: PATHNAME, bytes: BYTES, contentType: 'image/jpeg' };

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'colonyhub-files-'));
  vi.stubEnv('COLONYHUB_FILES_DIR', path.join(dir, 'files'));
  for (const name of ['VERCEL', 'BLOB_READ_WRITE_TOKEN', 'BLOB_STORE_ID']) vi.stubEnv(name, '');
  for (const store of ['PRIVATE', 'PUBLIC']) {
    vi.stubEnv(`BLOB_${store}_READ_WRITE_TOKEN`, '');
    vi.stubEnv(`BLOB_${store}_STORE_ID`, '');
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function contentOf(stream: ReadableStream | undefined): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

describe('the local folder', () => {
  it('writes, reads, overwrites and removes', async () => {
    const store = getFileStore();
    expect(await store.read(PATHNAME)).toBeNull();
    expect(await store.put({ store: 'private', ...JPEG })).toEqual({ url: null });
    const found = await store.read(PATHNAME);
    expect(found?.contentType).toBe('image/jpeg');
    expect(await contentOf(found?.stream)).toEqual(BYTES);

    await store.put({ store: 'private', ...JPEG, bytes: new Uint8Array([9]) });
    expect(await contentOf((await store.read(PATHNAME))?.stream)).toEqual(new Uint8Array([9]));

    await store.remove('private', PATHNAME);
    expect(await store.read(PATHNAME)).toBeNull();
    await expect(store.remove('private', PATHNAME)).resolves.toBeUndefined();
    expect(blob.put).not.toHaveBeenCalled();
  });

  it('keeps the two stores apart', async () => {
    const store = getFileStore();
    await store.put({ store: 'public', ...JPEG });
    expect(await store.read(PATHNAME)).toBeNull();
    expect(await contentOf((await store.read(PATHNAME, 'public'))?.stream)).toEqual(BYTES);
    await store.remove('private', PATHNAME);
    expect(await store.read(PATHNAME, 'public')).not.toBeNull();
  });

  it.each(['../rahasia.jpg', '2026/../../rahasia.jpg', '/etc/passwd', '2026/struk.jpg', PATHNAME + '/x'])(
    'refuses the pathname %s',
    async (pathname) => {
      const store = getFileStore();
      await expect(store.put({ store: 'private', ...JPEG, pathname })).rejects.toThrow('pathname');
      await expect(store.read(pathname)).rejects.toThrow('pathname');
      await expect(store.remove('private', pathname)).rejects.toThrow('pathname');
      expect(fs.readdirSync(dir)).toEqual([]);
    },
  );
});

describe('on Vercel without Blob', () => {
  it('refuses, and never writes to the disk', () => {
    vi.stubEnv('VERCEL', '1');
    expect(() => getFileStore()).toThrow(FileStoreUnavailableError);
    // Not one of ours: it cannot be right for both stores.
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'vercel_blob_rw_lain_x');
    expect(() => getFileStore()).toThrow(FileStoreUnavailableError);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('refuses the store that is missing when only one is connected', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('BLOB_PRIVATE_READ_WRITE_TOKEN', 'token-privat');
    const store = getFileStore();
    await expect(store.put({ store: 'public', ...JPEG })).rejects.toBeInstanceOf(FileStoreUnavailableError);
    await expect(store.remove('public', PATHNAME)).rejects.toBeInstanceOf(FileStoreUnavailableError);
    expect(blob.put).not.toHaveBeenCalled();
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});

describe('Vercel Blob', () => {
  beforeEach(() => {
    vi.stubEnv('BLOB_PRIVATE_READ_WRITE_TOKEN', 'token-privat');
    vi.stubEnv('BLOB_PUBLIC_READ_WRITE_TOKEN', 'token-publik');
  });

  it('keeps private files private and gives out no address', async () => {
    blob.put.mockResolvedValue({ url: 'https://x.private.blob.vercel-storage.com/a' });
    expect(await getFileStore().put({ store: 'private', ...JPEG })).toEqual({ url: null });
    const [pathname, body, options] = blob.put.mock.calls[0]!;
    expect(pathname).toBe(PATHNAME);
    expect(new Uint8Array(body)).toEqual(BYTES);
    expect(options).toMatchObject({
      access: 'private',
      token: 'token-privat',
      contentType: 'image/jpeg',
      addRandomSuffix: false,
      allowOverwrite: true,
    });
    expect(options.cacheControlMaxAge).toBe(60);
  });

  it('uploads public files with a cache of one day instead of one month', async () => {
    blob.put.mockResolvedValue({ url: 'https://x.public.blob.vercel-storage.com/a' });
    const { url } = await getFileStore().put({ store: 'public', ...JPEG });
    expect(url).toBe('https://x.public.blob.vercel-storage.com/a');
    expect(blob.put.mock.calls[0]![2]).toMatchObject({
      access: 'public',
      token: 'token-publik',
      cacheControlMaxAge: 86_400,
    });
  });

  it('uses the store id when there is no token, so the SDK signs in with OIDC', async () => {
    vi.stubEnv('BLOB_PRIVATE_READ_WRITE_TOKEN', '');
    vi.stubEnv('BLOB_PRIVATE_STORE_ID', 'store_privat');
    blob.put.mockResolvedValue({ url: 'x' });
    await getFileStore().put({ store: 'private', ...JPEG });
    const options = blob.put.mock.calls[0]![2];
    expect(options.storeId).toBe('store_privat');
    expect(options).not.toHaveProperty('token');
  });

  it('reads from the right store, and null means the object is gone', async () => {
    const stream = new Response('isi').body;
    blob.get.mockResolvedValue({ statusCode: 200, stream, blob: { contentType: 'image/jpeg' } });
    expect(await getFileStore().read(PATHNAME)).toEqual({ stream, contentType: 'image/jpeg' });
    expect(blob.get).toHaveBeenLastCalledWith(PATHNAME, { access: 'private', token: 'token-privat' });
    await getFileStore().read(PATHNAME, 'public');
    expect(blob.get).toHaveBeenLastCalledWith(PATHNAME, { access: 'public', token: 'token-publik' });
    blob.get.mockResolvedValue(null);
    expect(await getFileStore().read(PATHNAME)).toBeNull();
  });

  it('removes from the right store and passes a failure on', async () => {
    await getFileStore().remove('public', PATHNAME);
    expect(blob.del).toHaveBeenCalledWith(PATHNAME, expect.objectContaining({ token: 'token-publik' }));
    blob.del.mockRejectedValue(new Error('mati'));
    await expect(getFileStore().remove('private', PATHNAME)).rejects.toThrow('mati');
  });
});
