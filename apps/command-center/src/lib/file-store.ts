import fs from 'node:fs/promises';
import path from 'node:path';
import * as blob from '@vercel/blob';
import type { StoreKind } from '@colonyhub/db';
import { getPublicWebUrl } from './revalidate-web';

export interface FileStore {
  /** Writes the object, over an earlier attempt at the same pathname. Only public files get a url. */
  put(input: {
    store: StoreKind;
    pathname: string;
    bytes: Uint8Array;
    contentType: string;
  }): Promise<{ url: string | null }>;
  /** Null when there is no such object. */
  read(pathname: string, store?: StoreKind): Promise<{ stream: ReadableStream; contentType: string } | null>;
  /** Where everyone can open a file of the public store. Null when there is no such object. */
  publicUrl(pathname: string): Promise<string | null>;
  /** Also succeeds when the object is already gone. */
  remove(store: StoreKind, pathname: string): Promise<void>;
}

/** businessRoute answers this one with 503. */
export class FileStoreUnavailableError extends Error {
  constructor() {
    super('No file store is configured for this deployment.');
    this.name = 'FileStoreUnavailableError';
  }
}

type BlobCredentials = { token: string } | { storeId: string };

/**
 * One Blob store is either private or public, so each has its own variables, and a file may never end
 * up in, or be looked for in, any other store. An explicit token always wins in the SDK. A store id only
 * counts when the SDK also finds an OIDC token; without one it silently takes BLOB_READ_WRITE_TOKEN and
 * the store that belongs to it. So a store id next to that variable is refused, even while OIDC works.
 */
function blobCredentials(store: StoreKind): BlobCredentials | null {
  const { env } = process;
  const [token, storeId] = (
    store === 'private'
      ? [env.BLOB_PRIVATE_READ_WRITE_TOKEN, env.BLOB_PRIVATE_STORE_ID]
      : [env.BLOB_PUBLIC_READ_WRITE_TOKEN, env.BLOB_PUBLIC_STORE_ID]
  ).map((value) => value?.trim());
  if (token) return { token };
  if (!storeId) return null;
  if (env.BLOB_READ_WRITE_TOKEN?.trim()) throw new FileStoreUnavailableError();
  return { storeId };
}

/** Vercel Blob when it is configured, otherwise a local folder. On Vercel there is no such fallback. */
export function getFileStore(): FileStore {
  if (blobCredentials('private') || blobCredentials('public')) return blobStore;
  if (process.env.VERCEL) throw new FileStoreUnavailableError();
  return folderStore(process.env.COLONYHUB_FILES_DIR || path.join(process.cwd(), '.colonyhub-files'));
}

/**
 * Seconds that caches may keep a file. The default is a month, far too long for a public image that is
 * taken down: browsers keep their copy until it expires. 60 is the shortest Blob accepts.
 */
const CACHE_SECONDS: Record<StoreKind, number> = { private: 60, public: 24 * 60 * 60 };
/** The SDK retries by itself; this ends it before the function runs out of time. */
const TIMEOUT_MS = 30_000;

function requireCredentials(store: StoreKind): BlobCredentials {
  const credentials = blobCredentials(store);
  if (!credentials) throw new FileStoreUnavailableError();
  return credentials;
}

const blobStore: FileStore = {
  async put({ store, pathname, bytes, contentType }) {
    const { url } = await blob.put(pathname, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
      ...requireCredentials(store),
      access: store,
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: CACHE_SECONDS[store],
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { url: store === 'public' ? url : null };
  },
  async read(pathname, store = 'private') {
    const abortSignal = AbortSignal.timeout(TIMEOUT_MS);
    const found = await blob.get(pathname, { ...requireCredentials(store), access: store, abortSignal });
    if (found?.statusCode !== 200) return null;
    // At most 4 MB. Read here, so that the time limit covers Blob and not a slow phone on the other end.
    const bytes = await new Response(found.stream).arrayBuffer();
    return { stream: new Response(bytes).body!, contentType: found.blob.contentType };
  },
  async publicUrl(pathname) {
    try {
      const abortSignal = AbortSignal.timeout(TIMEOUT_MS);
      return (await blob.head(pathname, { ...requireCredentials('public'), abortSignal })).url;
    } catch (error) {
      if (error instanceof blob.BlobNotFoundError) return null;
      throw error;
    }
  },
  async remove(store, pathname) {
    await blob.del(pathname, { ...requireCredentials(store), abortSignal: AbortSignal.timeout(TIMEOUT_MS) });
  },
};

const PATHNAME_RE = /^\d{4}\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;
const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

/** For development and tests. */
function folderStore(dir: string): FileStore {
  const locate = (store: StoreKind, pathname: string) => {
    if (!PATHNAME_RE.test(pathname)) throw new Error('This is not a pathname of a stored file.');
    return path.join(dir, store, pathname);
  };
  return {
    async put({ store, pathname, bytes }) {
      const file = locate(store, pathname);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, bytes);
      return { url: null };
    },
    async read(pathname, store = 'private') {
      const file = locate(store, pathname);
      try {
        const stream = new Response(await fs.readFile(file)).body!;
        return { stream, contentType: CONTENT_TYPES[path.extname(file).slice(1)]! };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
    },
    // The public site serves this folder itself, outside Vercel: api/local-files.
    async publicUrl(pathname) {
      const isThere = await fs.stat(locate('public', pathname)).then(() => true, () => false);
      return isThere ? `${getPublicWebUrl()}/api/local-files/${pathname}` : null;
    },
    async remove(store, pathname) {
      await fs.rm(locate(store, pathname), { force: true });
    },
  };
}
