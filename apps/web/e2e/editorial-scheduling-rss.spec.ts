import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type APIRequestContext } from '@playwright/test';

const CC_URL = `http://127.0.0.1:${process.env.E2E_CC_PORT || '3101'}`;
const ORIGIN = { Origin: CC_URL };
const CRON_SECRET = process.env.CRON_SECRET || 'e2e-test-cron-secret';

async function login(request: APIRequestContext, who: 'admin' | 'reviewer' | 'editor') {
  const res = await request.post(`${CC_URL}/api/auth/login`, {
    data: { email: `${who}@colonyhub.local`, password: `colonyhub-${who}-dev` },
    headers: ORIGIN,
  });
  expect(res.status()).toBe(200);
}

test.describe.serial('Track 06 — Editorial scheduling, series covers & bilingual RSS 2.0', () => {
  let createdEnId = '';
  let createdIdId = '';

  test('RSS feeds render valid XML without fixtures and HTML heads expose per-locale autodiscovery', async ({
    request,
  }) => {
    const enFeedRes = await request.get('/insights/feed.xml');
    expect(enFeedRes.status()).toBe(200);
    expect(enFeedRes.headers()['content-type']).toContain('application/rss+xml');
    const enXml = await enFeedRes.text();
    expect(enXml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(enXml).toContain('xmlns:dc="http://purl.org/dc/elements/1.1/"');
    expect(enXml).toContain('xmlns:media="http://search.yahoo.com/mrss/"');
    // Preview fixtures never appear in RSS
    expect(enXml).not.toContain('separating-business-problems-from-website-feature-requests');

    const idFeedRes = await request.get('/id/insights/feed.xml');
    expect(idFeedRes.status()).toBe(200);
    expect(idFeedRes.headers()['content-type']).toContain('application/rss+xml');

    const enHomeHtml = await (await request.get('/')).text();
    expect(enHomeHtml).toContain('type="application/rss+xml"');
    expect(enHomeHtml).toContain('https://colonyhub.id/insights/feed.xml');

    const idHomeHtml = await (await request.get('/id')).text();
    expect(idHomeHtml).toContain('type="application/rss+xml"');
    expect(idHomeHtml).toContain('https://colonyhub.id/id/insights/feed.xml');
  });

  test('enforces RBAC on scheduling (editor 403) and auth on cron trigger (401)', async ({ request }) => {
    // Unauthenticated cron trigger -> 401
    expect((await request.post(`${CC_URL}/api/cron/publish-scheduled`)).status()).toBe(401);
    expect(
      (
        await request.post(`${CC_URL}/api/cron/publish-scheduled`, {
          headers: { Authorization: 'Bearer wrong-secret' },
        })
      ).status(),
    ).toBe(401);

    await login(request, 'editor');
    const createRes = await request.post(`${CC_URL}/api/articles`, {
      headers: ORIGIN,
      data: {
        locale: 'en',
        slug: 'reading-a-proof',
        title: 'Reading a proof & "quoting"',
        dek: 'How our studio marks print and UI proofs before release.',
        status: 'review',
        categorySlug: 'design',
        seriesKey: 'notes-from-work',
        tags: ['ai', 'proof'],
        featured: true,
        blocks: [
          { type: 'h2', text: 'Checking margins and hierarchy' },
          { type: 'p', text: 'Every revision starts from a printed or frozen snapshot.' },
        ],
      },
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as { article: { id: string; revision: number } };
    createdEnId = created.article.id;

    // Editor lacks insights:publish -> 403 on schedule
    const forbiddenSched = await request.post(`${CC_URL}/api/articles/${createdEnId}`, {
      headers: ORIGIN,
      data: {
        action: 'schedule',
        scheduledAt: '2026-12-30T02:00:00.000Z',
        expectedRevision: created.article.revision,
      },
    });
    expect(forbiddenSched.status()).toBe(403);
    await request.post(`${CC_URL}/api/auth/logout`, { headers: ORIGIN });
  });

  test('Schedule A -> Save Draft B -> embargo -> worker publishes A to web & RSS while editor keeps B', async ({
    request,
  }) => {
    await login(request, 'reviewer');

    // Read current revision
    const getRes = await request.get(`${CC_URL}/api/articles/${createdEnId}`);
    expect(getRes.status()).toBe(200);
    const state = (await getRes.json()) as { article: { revision: number; translationGroupId: string } };

    // Schedule A for 2026-12-30 09:00 WIB (02:00 UTC)
    const schedRes = await request.post(`${CC_URL}/api/articles/${createdEnId}`, {
      headers: ORIGIN,
      data: {
        action: 'schedule',
        scheduledAt: '2026-12-30T02:00:00.000Z',
        expectedRevision: state.article.revision,
      },
    });
    expect(schedRes.status()).toBe(200);
    const schedData = (await schedRes.json()) as { article: { revision: number } };

    // Save newer Draft B while A is pending
    const draftBRes = await request.patch(`${CC_URL}/api/articles/${createdEnId}`, {
      headers: ORIGIN,
      data: {
        slug: 'reading-a-proof-draft-b',
        title: 'Unapproved Draft B Title',
        dek: 'Draft B is still in progress.',
        status: 'draft',
        seriesKey: 'ai',
        expectedRevision: schedData.article.revision,
      },
    });
    expect(draftBRes.status()).toBe(200);

    // Embargo check BEFORE scheduled time: both slugs are 404, absent from RSS & sitemap
    const earlyRun = await request.post(
      `${CC_URL}/api/cron/publish-scheduled?now=${encodeURIComponent('2026-12-30T01:59:00.000Z')}`,
      { headers: { Authorization: `Bearer ${CRON_SECRET}` } },
    );
    expect(earlyRun.status()).toBe(200);
    expect((await earlyRun.json()).publishedCount).toBe(0);

    expect((await request.get('/insights/reading-a-proof')).status()).toBe(404);
    expect((await request.get('/insights/reading-a-proof-draft-b')).status()).toBe(404);
    expect(await (await request.get('/insights/feed.xml')).text()).not.toContain('reading-a-proof');
    expect(await (await request.get('/sitemaps/insights.xml')).text()).not.toContain('reading-a-proof');

    // Create paired ID article and publish it directly to verify EN/ID RSS isolation & covers
    const createId = await request.post(`${CC_URL}/api/articles`, {
      headers: ORIGIN,
      data: {
        locale: 'id',
        translationGroupId: state.article.translationGroupId,
        slug: 'membaca-proof',
        title: 'Membaca lembar proof',
        dek: 'Catatan kerja tentang pemeriksaan revisi desain.',
        status: 'published',
        categorySlug: 'design',
        seriesKey: 'notes-from-work',
        tags: ['ai'],
        blocks: [{ type: 'p', text: 'Isi catatan kerja dalam Bahasa Indonesia.' }],
      },
    });
    expect(createId.status()).toBe(201);
    createdIdId = ((await createId.json()) as { article: { id: string } }).article.id;

    // Trigger worker AT scheduled time -> Snapshot A goes live!
    const dueRun = await request.post(
      `${CC_URL}/api/cron/publish-scheduled?now=${encodeURIComponent('2026-12-30T02:00:00.000Z')}`,
      { headers: { Authorization: `Bearer ${CRON_SECRET}` } },
    );
    expect(dueRun.status()).toBe(200);
    const dueJson = (await dueRun.json()) as { publishedCount: number; revalidationSent: number };
    expect(dueJson.publishedCount).toBe(1);
    expect(dueJson.revalidationSent).toBeGreaterThanOrEqual(1);

    // Public EN detail page shows Snapshot A (NOT Draft B) with notes-from-work:v1 cover (tag 'ai' did not override!)
    const liveEnRes = await request.get('/insights/reading-a-proof');
    expect(liveEnRes.status()).toBe(200);
    const liveEnHtml = await liveEnRes.text();
    expect(liveEnHtml).toContain('Reading a proof &amp; &quot;quoting&quot;');
    expect(liveEnHtml).not.toContain('Unapproved Draft B Title');
    expect(liveEnHtml).toContain('/images/insights/series/notes-from-work/v1/hero-1280x720.webp');
    expect(liveEnHtml).toContain('https://colonyhub.id/images/insights/series/notes-from-work/v1/social-1200x630.jpg');
    expect(liveEnHtml).toMatch(/href[Ll]ang["\\:=]+id/);

    // Draft B slug stays 404 publicly while Command Center editor still reads Draft B
    expect((await request.get('/insights/reading-a-proof-draft-b')).status()).toBe(404);
    const editorCheck = await (await request.get(`${CC_URL}/api/articles/${createdEnId}`)).json();
    expect(editorCheck.article.title).toBe('Unapproved Draft B Title');
    expect(editorCheck.publishedSnapshot.slug).toBe('reading-a-proof');

    // Verify EN & ID RSS feeds strictly separated with XML escaping, dc:creator, GUID, media:thumbnail
    const enFeed = await (await request.get('/insights/feed.xml')).text();
    expect(enFeed).toContain('<title>Reading a proof &amp; &quot;quoting&quot;</title>');
    expect(enFeed).toContain(`<guid isPermaLink="false">urn:colonyhub:article:${createdEnId}</guid>`);
    expect(enFeed).toContain('<dc:creator>colonyhub Editorial</dc:creator>');
    expect(enFeed).toContain('https://colonyhub.id/images/insights/series/notes-from-work/v1/social-1200x630.jpg');
    expect(enFeed).not.toContain('membaca-proof');

    const idFeed = await (await request.get('/id/insights/feed.xml')).text();
    expect(idFeed).toContain('<title>Membaca lembar proof</title>');
    expect(idFeed).toContain(`<guid isPermaLink="false">urn:colonyhub:article:${createdIdId}</guid>`);
    expect(idFeed).not.toContain('reading-a-proof');

    // Rename published slug via Publish now -> 308 redirect works AND RSS GUID stays identical!
    const latestState = await (await request.get(`${CC_URL}/api/articles/${createdEnId}`)).json();
    const renameRes = await request.patch(`${CC_URL}/api/articles/${createdEnId}`, {
      headers: ORIGIN,
      data: {
        slug: 'reading-a-proof-v2',
        title: 'Reading a proof & "quoting"',
        dek: 'How our studio marks print and UI proofs before release.',
        status: 'published',
        seriesKey: 'notes-from-work',
        expectedRevision: latestState.article.revision,
      },
    });
    expect(renameRes.status()).toBe(200);
    const redirectRes = await request.get('/insights/reading-a-proof', { maxRedirects: 0 });
    expect(redirectRes.status()).toBe(308);
    expect(redirectRes.headers().location).toContain('/insights/reading-a-proof-v2');

    const enFeedAfterRename = await (await request.get('/insights/feed.xml')).text();
    expect(enFeedAfterRename).toContain(`<guid isPermaLink="false">urn:colonyhub:article:${createdEnId}</guid>`);
    expect(enFeedAfterRename).toContain('<link>https://colonyhub.id/insights/reading-a-proof-v2</link>');
  });

  test('renders series cover images across 375px, 768px, and 1440px with zero overflow and valid alt text', async ({
    page,
  }) => {
    const shotsDir = '/Users/naoo/.gemini/antigravity-cli/brain/ee2b7f13-0919-45fd-b4d2-1595703f4f14/scratch/track06-shots';
    fs.mkdirSync(shotsDir, { recursive: true });

    for (const vp of [
      { label: '375', width: 375, height: 812 },
      { label: '768', width: 768, height: 1024 },
      { label: '1440', width: 1440, height: 900 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const route of ['/', '/insights', '/insights/reading-a-proof-v2']) {
        await page.goto(route, { waitUntil: 'networkidle' });
        if (route === '/') {
          await page.locator('#insights').scrollIntoViewIfNeeded();
        }
        await page.waitForFunction(() => {
          const imgs = Array.from(document.querySelectorAll('img')).filter((img) =>
            img.getAttribute('src')?.includes('/images/insights/series/'),
          );
          return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
        });
        const check = await page.evaluate(() => {
          const imgs = Array.from(document.querySelectorAll('img')).filter((img) =>
            img.getAttribute('src')?.includes('/images/insights/series/'),
          );
          return {
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            coverCount: imgs.length,
            allLoaded: imgs.every((img) => img.complete && img.naturalWidth > 0),
            missingAlt: imgs.filter((img) => img.getAttribute('alt') === null).length,
          };
        });
        expect(check.overflow, `zero overflow at ${vp.label}px on ${route}`).toBeLessThanOrEqual(1);
        expect(check.coverCount, `cover images rendered on ${route}`).toBeGreaterThan(0);
        expect(check.allLoaded, `all cover images loaded on ${route}`).toBe(true);
        expect(check.missingAlt, `all cover images have alt attribute on ${route}`).toBe(0);
      }

      if (vp.width === 375) {
        await page.goto('/', { waitUntil: 'networkidle' });
        const insSection = page.locator('#insights');
        await insSection.scrollIntoViewIfNeeded();
        await page.waitForTimeout(200);
        await insSection.screenshot({ path: path.join(shotsDir, 'home-insights-375.png') });
        await page.goto('/insights', { waitUntil: 'networkidle' });
        await page.screenshot({ path: path.join(shotsDir, 'insights-list-375.png') });
      }
      if (vp.width === 1440) {
        await page.goto('/insights/reading-a-proof-v2', { waitUntil: 'networkidle' });
        await page.screenshot({ path: path.join(shotsDir, 'article-detail-1440.png') });
      }
    }
  });

  test.afterAll(async ({ request }) => {
    await login(request, 'reviewer');
    for (const id of [createdEnId, createdIdId].filter(Boolean)) {
      const getRes = await request.get(`${CC_URL}/api/articles/${id}`);
      if (!getRes.ok()) continue;
      const state = await getRes.json();
      if (state.article?.status !== 'archived' || state.publishedSnapshot) {
        await request.patch(`${CC_URL}/api/articles/${id}`, {
          headers: ORIGIN,
          data: { status: 'archived', expectedRevision: state.article.revision },
        });
      }
    }
  });

  test('cleanup: archives test articles and removes them from public routes & RSS', async ({ request }) => {
    await login(request, 'reviewer');
    for (const id of [createdEnId, createdIdId].filter(Boolean)) {
      const state = await (await request.get(`${CC_URL}/api/articles/${id}`)).json();
      const res = await request.patch(`${CC_URL}/api/articles/${id}`, {
        headers: ORIGIN,
        data: { status: 'archived', expectedRevision: state.article.revision },
      });
      expect(res.status()).toBe(200);
    }
    expect((await request.get('/insights/reading-a-proof-v2')).status()).toBe(404);
    expect(await (await request.get('/insights/feed.xml')).text()).not.toContain('reading-a-proof-v2');
  });
});
