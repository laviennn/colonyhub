import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  attachFile,
  businessAudit,
  findStoredFile,
  getPostgresDb,
  storedFiles,
  type FileOwnerType,
  type MenuKey,
  type MenuPermissionFlags,
} from '@colonyhub/db';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/business/files/[id]/route';
import { POST } from '@/app/api/business/files/upload/[purpose]/route';
import { signInWith } from './accounts-fixture';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const ORIGIN = 'http://cc.test';
const MB = 1024 * 1024;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('isi foto')]);
const PDF = Buffer.from('%PDF-1.7\nisi');

type Permissions = Partial<Record<MenuKey, Partial<MenuPermissionFlags>>>;
type Upload = { name?: string; operationId?: string; type?: string; headers?: Record<string, string> };

describe.skipIf(!databaseUrl)('file routes', () => {
  let dir: string;

  beforeAll(async () => {
    await resetBusinessTestDatabase(databaseUrl);
  });
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'colonyhub-files-'));
    vi.stubEnv('COLONYHUB_FILES_DIR', path.join(dir, 'files'));
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubEnv('BUSINESS_SUITE_ENABLED', '1');
    session.token = undefined;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function signIn(access: Permissions | 'superadmin') {
    const signedIn = await signInWith(access);
    session.token = signedIn.token;
    return signedIn;
  }
  const savedFiles = () =>
    fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).length;

  async function upload(purpose: string, body: BodyInit | null, options: Upload = {}): Promise<Response> {
    const { name = 'struk.jpg', operationId = crypto.randomUUID(), type = 'image/jpeg', headers } = options;
    return POST(
      new Request(`${ORIGIN}/api/business/files/upload/${purpose}`, {
        method: 'POST',
        headers: {
          origin: ORIGIN,
          'content-type': type,
          'x-file-name': encodeURIComponent(name),
          'x-operation-id': operationId,
          ...headers,
        },
        body,
        ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
      } as RequestInit),
      { params: Promise.resolve({ purpose }) },
    );
  }
  async function uploaded(purpose: string, body: BodyInit, options?: Upload): Promise<string> {
    const response = await upload(purpose, body, options);
    expect(response.status).toBe(201);
    return (await response.json()).value.id;
  }
  const read = (id: string) =>
    GET(new Request(`${ORIGIN}/api/business/files/${id}`), { params: Promise.resolve({ id }) });
  const codeOf = async (response: Response) => [response.status, (await response.json()).code];

  async function attach(fileId: string, ownerType: string, userId: string) {
    const actor = { userId, label: 'tes', correlationId: 'tes' };
    const attached = await getPostgresDb().transaction((tx) =>
      attachFile(tx, { fileId, ownerType: ownerType as FileOwnerType, ownerId: crypto.randomUUID(), actor }),
    );
    expect(attached).toBe(true);
  }

  describe('upload', () => {
    it.each<[string, Permissions, Permissions]>([
      ['pengeluaran', { finance: { create: true } }, { finance: { view: true, edit: true, publish: true, delete: true } }],
      ['pembayaran', { finance: { publish: true } }, { finance: { view: true, create: true, edit: true, delete: true } }],
      ['honor-kol', { kol: { edit: true } }, { kol: { view: true, create: true, delete: true }, finance: { create: true } }],
      ['portofolio', { portfolio: { edit: true } }, { portfolio: { view: true, create: true, publish: true, delete: true } }],
    ])('for %s needs its own permission', async (purpose, enough, notEnough) => {
      await signIn(notEnough);
      expect(await codeOf(await upload(purpose, JPEG))).toEqual([403, 'forbidden']);
      expect(savedFiles()).toBe(0);
      await signIn(enough);
      expect((await upload(purpose, JPEG)).status).toBe(201);
      expect(savedFiles()).toBe(1);
    });

    it.each(['lain', 'constructor', '__proto__', 'toString', ''])('answers 404 for the purpose "%s"', async (purpose) => {
      await signIn('superadmin');
      expect(await codeOf(await upload(purpose, JPEG))).toEqual([404, 'not_found']);
      expect(savedFiles()).toBe(0);
    });

    it('stores what was sent, under a pathname that has nothing of the name', async () => {
      const { user } = await signIn({ finance: { create: true } });
      const response = await upload('pengeluaran', JPEG, { name: '../../../etc/struk makan siang.jpg' });
      expect(response.status).toBe(201);
      const { value } = await response.json();
      expect(value).toEqual({
        id: expect.any(String),
        url: null,
        originalName: 'struk makan siang.jpg',
        contentType: 'image/jpeg',
        byteSize: JPEG.length,
      });
      const file = (await findStoredFile(value.id))!;
      expect(file).toMatchObject({
        store: 'private',
        ownerType: null,
        uploadedBy: user.id,
        sha256: crypto.createHash('sha256').update(JPEG).digest('hex'),
      });
      expect(file.pathname).toMatch(/^20\d\d\/[0-9a-f-]{36}\.jpg$/);
      expect(fs.readFileSync(path.join(dir, 'files', 'private', file.pathname)).equals(JPEG)).toBe(true);
    });

    it('decides the type by the content, not by the name or the header', async () => {
      await signIn({ finance: { create: true } });
      const bad: [BodyInit | null, string, string][] = [
        ['<!doctype html><script>alert(1)</script>', 'struk.jpg', 'image/jpeg'],
        ['<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>', 'logo.svg', 'image/svg+xml'],
        ['<svg xmlns="http://www.w3.org/2000/svg"/>', 'logo.png', 'image/png'],
        [null, 'kosong.pdf', 'application/pdf'],
      ];
      for (const [body, name, type] of bad) {
        expect(await codeOf(await upload('pengeluaran', body, { name, type }))).toEqual([415, 'unsupported_file']);
      }
      expect(savedFiles()).toBe(0);
      const response = await upload('pengeluaran', PDF, { name: 'nota.jpg', type: 'text/html' });
      expect((await response.json()).value.contentType).toBe('application/pdf');
    });

    it('takes images only for the portfolio, and puts them in the public store', async () => {
      await signIn({ portfolio: { edit: true } });
      expect(await codeOf(await upload('portofolio', PDF, { name: 'a.pdf' }))).toEqual([415, 'unsupported_file']);
      const file = (await findStoredFile(await uploaded('portofolio', JPEG)))!;
      expect(file.store).toBe('public');
      expect(fs.existsSync(path.join(dir, 'files', 'public', file.pathname))).toBe(true);
    });

    it('takes 4 MB and stops reading beyond it, whatever Content-Length says', async () => {
      await signIn({ finance: { create: true } });
      const file = Buffer.alloc(4 * MB + 1);
      JPEG.copy(file);
      expect((await upload('pengeluaran', file.subarray(0, 4 * MB))).status).toBe(201);
      expect(await codeOf(await upload('pengeluaran', file))).toEqual([413, 'body_too_large']);

      let sent = 0;
      const endless = new ReadableStream<Uint8Array>({
        pull(controller) {
          sent += 1;
          controller.enqueue(new Uint8Array(MB));
        },
      });
      const response = await upload('pengeluaran', endless, { headers: { 'content-length': '10' } });
      expect(await codeOf(response)).toEqual([413, 'body_too_large']);
      expect(sent).toBeLessThan(8);
      expect(savedFiles()).toBe(1);
    });

    it('answers a retry with the same file', async () => {
      await signIn({ finance: { create: true } });
      const operationId = crypto.randomUUID();
      const id = await uploaded('pengeluaran', JPEG, { operationId });
      const retry = await upload('pengeluaran', JPEG, { operationId });
      expect(await retry.json()).toMatchObject({ ok: true, replayed: true, value: { id } });
      expect(savedFiles()).toBe(1);
      expect(await codeOf(await upload('pengeluaran', PDF, { operationId }))).toEqual([422, 'operation_reused']);
      expect(await codeOf(await upload('pengeluaran', JPEG, { operationId: '' }))).toEqual([422, 'invalid_operation_id']);
    });

    it('lets a retry finish an upload that stopped before the object was written', async () => {
      await signIn({ finance: { create: true } });
      const operationId = crypto.randomUUID();
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      // A file where the folder should be makes every write fail.
      fs.writeFileSync(path.join(dir, 'files'), '');
      try {
        const failed = await upload('pengeluaran', JPEG, { operationId });
        expect(failed.status).toBe(500);
        expect((await failed.json()).correlationId).toMatch(/^[0-9a-f-]{36}$/);
      } finally {
        logged.mockRestore();
      }
      fs.rmSync(path.join(dir, 'files'));
      const id = await uploaded('pengeluaran', JPEG, { operationId });
      expect(Buffer.from(await (await read(id)).arrayBuffer()).equals(JPEG)).toBe(true);
    });

    it('survives a name that is missing or not encoded properly', async () => {
      await signIn({ finance: { create: true } });
      for (const header of ['%E0%A4%A', '']) {
        const response = await upload('pengeluaran', JPEG, { headers: { 'x-file-name': header } });
        expect((await response.json()).value.originalName).toBe('berkas.jpg');
      }
    });

    it('answers 503 on Vercel without a Blob store, and keeps nothing', async () => {
      await signIn({ finance: { create: true } });
      vi.stubEnv('VERCEL', '1');
      const before = (await getPostgresDb().select().from(storedFiles)).length;
      const response = await upload('pengeluaran', JPEG);
      expect(await codeOf(response)).toEqual([503, 'file_store_required']);
      expect((await getPostgresDb().select().from(storedFiles)).length).toBe(before);
      expect(savedFiles()).toBe(0);
    });
  });

  describe('read', () => {
    it('shows a new file to its uploader only', async () => {
      await signIn({ finance: { create: true } });
      const id = await uploaded('pengeluaran', JPEG);
      expect((await read(id)).status).toBe(200);
      await signIn('superadmin');
      expect(await codeOf(await read(id))).toEqual([403, 'forbidden']);
      session.token = undefined;
      expect(await codeOf(await read(id))).toEqual([401, 'session_required']);
    });

    it('shows the proof of an expense only with finance:view', async () => {
      const { user } = await signIn({ finance: { create: true } });
      const id = await uploaded('pengeluaran', JPEG);
      await attach(id, 'expense', user.id);
      expect(await codeOf(await read(id))).toEqual([403, 'forbidden']);
      const audit = await getPostgresDb().select().from(businessAudit);
      expect(audit.filter((row) => row.entityId === id && row.result === 'denied')).toMatchObject([
        { actorId: user.id, action: 'access.denied', entityType: 'file' },
      ]);
      await signIn({ kol: { view: true, edit: true }, clients: { view: true } });
      expect(await codeOf(await read(id))).toEqual([403, 'forbidden']);
      await signIn({ finance: { view: true } });
      expect((await read(id)).status).toBe(200);
    });

    it('shows a file with an unknown kind of owner to nobody', async () => {
      await signIn('superadmin');
      const id = await uploaded('pengeluaran', JPEG);
      await getPostgresDb().update(storedFiles).set({ ownerType: 'lain', ownerId: crypto.randomUUID() });
      expect(await codeOf(await read(id))).toEqual([403, 'forbidden']);
    });

    it('sends headers that keep the file out of caches and stop the browser from guessing', async () => {
      await signIn({ finance: { create: true } });
      const name = 'struk "makan"; siang; filename=x.html é.pdf';
      const response = await read(await uploaded('pengeluaran', PDF, { name }));
      expect(response.status).toBe(200);
      expect(Object.fromEntries(response.headers)).toEqual({
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'content-type': 'application/pdf',
        'content-disposition':
          `inline; filename="struk _makan__ siang_ filename_x.html _.pdf"; ` +
          `filename*=UTF-8''struk%20%22makan%22%3B%20siang%3B%20filename%3Dx.html%20%C3%A9.pdf`,
      });
      expect(Buffer.from(await response.arrayBuffer()).equals(PDF)).toBe(true);
    });

    it.each([
      ['nota.html', PDF, 'nota.pdf'],
      ['struk.exe', JPEG, 'struk.jpg'],
      ['struk.JPEG', JPEG, 'struk.jpg'],
      ['nota v1.2', PDF, 'nota v1.2.pdf'],
      ['IMG_0001', JPEG, 'IMG_0001.jpg'],
      ['.html', PDF, 'berkas.pdf'],
      ['nota.pdf.', PDF, 'nota.pdf'],
    ])('offers %s for saving with the extension of its content', async (name, content, expected) => {
      await signIn({ finance: { create: true } });
      const response = await read(await uploaded('pengeluaran', content, { name }));
      expect(response.headers.get('content-disposition')).toBe(
        `inline; filename="${expected}"; filename*=UTF-8''${encodeURIComponent(expected)}`,
      );
    });

    it('answers 404 for an unknown id and for an object that is gone', async () => {
      await signIn('superadmin');
      expect(await codeOf(await read(crypto.randomUUID()))).toEqual([404, 'not_found']);
      expect(await codeOf(await read('bukan-uuid'))).toEqual([404, 'not_found']);
      const id = await uploaded('pengeluaran', JPEG);
      fs.rmSync(path.join(dir, 'files'), { recursive: true });
      expect(await codeOf(await read(id))).toEqual([404, 'not_found']);
    });
  });
});
