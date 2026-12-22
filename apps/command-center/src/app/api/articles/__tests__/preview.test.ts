import { listAuthors, saveCmsArticle } from '@colonyhub/db';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { signInWith, openLocalStore } from '@/lib/__tests__/accounts-fixture';
import { POST } from '../[id]/preview/route';

const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

let cleanUp: () => void;
beforeAll(() => {
  delete process.env.DATABASE_URL;
  cleanUp = openLocalStore();
});
afterAll(() => cleanUp());

const preview = async (id: string) =>
  POST(new Request('http://cc.test/api/articles/x/preview', { method: 'POST' }), {
    params: Promise.resolve({ id }),
  });

it('makes a preview link only for people who may view Insights', async () => {
  const { article } = await saveCmsArticle({
    locale: 'en',
    slug: 'contoh-artikel',
    title: 'Contoh artikel',
    dek: 'Ringkasan contoh.',
    status: 'draft',
    categorySlug: 'strategy',
    seriesKey: 'insights-default',
    tags: [],
    actorId: 'tes',
    authorId: (await listAuthors())[0]?.id ?? '',
    reviewerId: null,
    blocks: [],
    references: [],
    relatedServices: [],
    featured: false,
    seo: {},
  });

  session.token = undefined;
  expect((await preview(article.id)).status).toBe(401);

  session.token = (await signInWith({ insights: { create: true, edit: true }, tracking: { view: true } })).token;
  for (const id of [article.id, 'tidak-ada']) {
    const refused = await preview(id);
    expect(refused.status).toBe(403);
    expect(await refused.json()).not.toHaveProperty('previewUrl');
  }

  session.token = (await signInWith({ insights: { view: true } })).token;
  const allowed = await preview(article.id);
  expect(allowed.status).toBe(200);
  expect((await allowed.json()).previewUrl).toContain('/api/preview?token=');
  expect((await preview('tidak-ada')).status).toBe(404);
});
