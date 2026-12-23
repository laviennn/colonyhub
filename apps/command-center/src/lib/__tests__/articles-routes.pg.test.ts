import {
  categories,
  createAuthor,
  getArticleEditorialState,
  getPostgresDb,
  listPublishedArticleSnapshots,
  runDueArticleSchedules,
} from '@colonyhub/db';
import { resetBusinessTestDatabase } from '@colonyhub/db/business/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as create } from '@/app/api/articles/route';
import { PATCH, POST as act } from '@/app/api/articles/[id]/route';
import { signInWith } from './accounts-fixture';

const databaseUrl = process.env.BUSINESS_TEST_DATABASE_URL ?? '';
const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const ORIGIN = 'http://cc.test';
const article = (status: string, slug = 'contoh-artikel') => ({
  locale: 'id',
  slug,
  title: 'Contoh artikel',
  dek: 'Ringkasan contoh artikel.',
  categorySlug: 'strategy',
  status,
  blocks: [{ type: 'paragraph', text: 'Isi contoh.' }],
});

async function call(handler: typeof PATCH, method: string, body: unknown, id = '') {
  const request = new Request(`${ORIGIN}/api/articles/${id}`, {
    method,
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const response = await handler(request, { params: Promise.resolve({ id }) });
  return { status: response.status, body: await response.json() };
}
const add = (body: unknown) => call(create as unknown as typeof PATCH, 'POST', body);
const slugs = async () => (await listPublishedArticleSnapshots({ locale: 'id' })).map(({ slug }) => slug);

// The JSON store of the other tests knows no foreign keys, so only a real database shows what it refuses.
describe.skipIf(!databaseUrl)('articles in Postgres', () => {
  let email: string;

  beforeAll(() => {
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubGlobal('fetch', async () => Response.json({ revalidated: [] }));
  });
  beforeEach(async () => {
    await resetBusinessTestDatabase(databaseUrl);
    await getPostgresDb()
      .insert(categories)
      .values({ slug: 'strategy', nameEn: 'Strategy', nameId: 'Strategi' })
      .onConflictDoNothing();
    await createAuthor({ displayName: 'Redaksi Contoh', role: 'Redaksi', consentApproved: true });
    const account = await signInWith('superadmin');
    session.token = account.token;
    email = account.user.email;
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('publishes a draft, changes it, and archives it', async () => {
    const { body } = await add(article('draft'));
    const { id } = body.article;
    expect(await slugs()).toEqual([]);

    const published = await call(PATCH, 'PATCH', { status: 'published', expectedRevision: 1 }, id);
    expect(published.body).toMatchObject({ ok: true, article: { status: 'published' } });
    expect(await slugs()).toEqual(['contoh-artikel']);
    // Who published is kept as the account; the reviewer is someone from the authors, or nobody.
    expect((await getArticleEditorialState(id))!.publishedSnapshot).toMatchObject({ actorId: email, reviewerId: null });

    const again = await call(PATCH, 'PATCH', { status: 'published', slug: 'nama-baru', expectedRevision: 2 }, id);
    expect(again.body).toMatchObject({ ok: true });
    expect(await slugs()).toEqual(['nama-baru']);

    expect((await call(PATCH, 'PATCH', { status: 'archived', expectedRevision: 3 }, id)).status).toBe(200);
    expect(await slugs()).toEqual([]);
  });

  it('publishes a new article at once', async () => {
    expect(await add(article('published'))).toMatchObject({ status: 201, body: { ok: true } });
    expect(await slugs()).toEqual(['contoh-artikel']);
  });

  it('publishes on schedule', async () => {
    const { id } = (await add(article('draft'))).body.article;
    const scheduledAt = new Date(Date.now() + 3_600_000).toISOString();
    const scheduled = await call(act, 'POST', { action: 'schedule', scheduledAt, expectedRevision: 1 }, id);
    expect(scheduled.body).toMatchObject({ ok: true });
    expect(await slugs()).toEqual([]);
    const run = await runDueArticleSchedules({ now: new Date(Date.now() + 7_200_000) });
    expect(run).toMatchObject({ published: [{ articleId: id }], failed: [] });
    expect(await slugs()).toEqual(['contoh-artikel']);
  });
});
