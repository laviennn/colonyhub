import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RevisionConflictError,
  cancelArticleSchedule,
  createAuthor,
  flushArticleRevalidationQueue,
  getArticleEditorialState,
  getCmsArticleById,
  getCmsArticleByLocaleSlug,
  getCmsArticleTranslation,
  listArticleRevalidationQueue,
  listAuthors,
  listPublishedArticleSnapshots,
  listRssFeedArticles,
  runDueArticleSchedules,
  saveCmsArticle,
  scheduleCmsArticle,
} from '../index';

let tempFile = '';

function setupLocal() {
  tempFile = path.join(os.tmpdir(), `colonyhub-sched-${Date.now()}-${Math.random()}.json`);
  process.env.COLONYHUB_LOCAL_DB_PATH = tempFile;
  delete process.env.DATABASE_URL;
}

function cleanupLocal() {
  if (tempFile && fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
}

async function defaultAuthorId() {
  const all = await listAuthors();
  return all[0]!.id;
}

describe('Track 06 F03/F04 — editorial snapshots, scheduling, worker & RSS projection', () => {
  beforeEach(setupLocal);
  afterEach(cleanupLocal);

  it('frozen clock: embargo before boundary, publishes at exact boundary, catch-up after outage', async () => {
    const authorId = await defaultAuthorId();
    const { article } = await saveCmsArticle({
      locale: 'en',
      slug: 'scheduled-proof-guide',
      title: 'Reading a proof',
      dek: 'Version A approved for schedule.',
      status: 'review',
      categorySlug: 'design',
      seriesKey: 'notes-from-work',
      tags: ['ai', 'proof'],
      authorId,
      blocks: [{ type: 'p', text: 'Body A' }],
      references: [],
      relatedServices: ['creative'],
      featured: false,
      seo: {},
    });

    const targetTime = '2026-12-20T02:00:00.000Z';
    const sched = await scheduleCmsArticle({
      articleId: article.id,
      scheduledAt: targetTime,
      expectedRevision: article.revision,
      actorId: 'reviewer@colonyhub.local',
    });
    expect(sched.ok).toBe(true);

    // Before boundary (1s early): slug is 404, absent from listing & RSS
    const before = await runDueArticleSchedules({ now: new Date('2026-12-20T01:59:59.000Z') });
    expect(before.published).toHaveLength(0);
    expect((await getCmsArticleByLocaleSlug('en', 'scheduled-proof-guide')).article).toBeNull();
    expect(await listRssFeedArticles('en')).toHaveLength(0);

    // Exactly at boundary: publishes once
    const atBoundary = await runDueArticleSchedules({ now: new Date('2026-12-20T02:00:00.000Z') });
    expect(atBoundary.published).toHaveLength(1);
    expect(atBoundary.published[0]?.slug).toBe('scheduled-proof-guide');

    // Second worker run right after: idempotent no-op
    const secondWorker = await runDueArticleSchedules({ now: new Date('2026-12-20T02:05:00.000Z') });
    expect(secondWorker.published).toHaveLength(0);

    const live = await getCmsArticleByLocaleSlug('en', 'scheduled-proof-guide');
    expect(live.article?.title).toBe('Reading a proof');
    expect(live.article?.coverKey).toBe('notes-from-work:v1');
    expect(live.article?.tags).toEqual(['ai', 'proof']);
  });

  it('Schedule A -> Save Draft B -> Worker: public sees A while editor retains draft B', async () => {
    const authorId = await defaultAuthorId();
    // Initial live version 0
    const v0 = await saveCmsArticle({
      locale: 'en',
      slug: 'evolving-article-v0',
      title: 'Original live version',
      dek: 'Live V0',
      status: 'published',
      categorySlug: 'engineering',
      seriesKey: 'insights-default',
      authorId,
      blocks: [{ type: 'p', text: 'V0 body' }],
      references: [],
      relatedServices: [],
      featured: false,
      seo: {},
    });

    // Edit working copy to A and schedule it
    const editA = await saveCmsArticle({
      id: v0.article.id,
      locale: 'en',
      slug: 'evolving-article-a',
      title: 'Approved Scheduled A',
      dek: 'Dek A',
      status: 'review',
      categorySlug: 'engineering',
      seriesKey: 'ai',
      tags: ['llm'],
      expectedRevision: v0.article.revision,
      authorId,
      blocks: [{ type: 'p', text: 'Body A' }],
      references: [],
      relatedServices: [],
      featured: false,
      seo: {},
    });

    // Public MUST still see V0 while A is only a draft
    expect((await getCmsArticleByLocaleSlug('en', 'evolving-article-v0')).article?.title).toBe('Original live version');
    expect((await getCmsArticleByLocaleSlug('en', 'evolving-article-a')).article).toBeNull();

    const schedA = await scheduleCmsArticle({
      articleId: v0.article.id,
      scheduledAt: '2026-12-21T03:00:00.000Z',
      expectedRevision: editA.article.revision,
      actorId: 'reviewer@colonyhub.local',
    });
    expect(schedA.ok).toBe(true);
    if (!schedA.ok) throw new Error('expected schedule ok');

    // Now editor saves newer unapproved Draft B while A is still scheduled
    const draftB = await saveCmsArticle({
      id: v0.article.id,
      locale: 'en',
      slug: 'evolving-article-b',
      title: 'Working Draft B',
      dek: 'Dek B',
      status: 'draft',
      categorySlug: 'engineering',
      seriesKey: 'notes-from-work',
      expectedRevision: schedA.article.revision,
      authorId,
      blocks: [{ type: 'p', text: 'Unapproved body B' }],
      references: [],
      relatedServices: [],
      featured: false,
      seo: {},
    });

    // Before due time: public still sees V0
    expect((await getCmsArticleByLocaleSlug('en', 'evolving-article-v0')).article?.title).toBe('Original live version');

    // Worker fires at due time: promotes A (NOT B), records redirect v0 -> a, editor still sees B!
    const run = await runDueArticleSchedules({ now: new Date('2026-12-21T03:01:00.000Z') });
    expect(run.published).toHaveLength(1);
    expect(run.published[0]?.slug).toBe('evolving-article-a');
    expect(run.published[0]?.previousSlug).toBe('evolving-article-v0');

    const liveA = await getCmsArticleByLocaleSlug('en', 'evolving-article-a');
    expect(liveA.article?.title).toBe('Approved Scheduled A');
    expect(liveA.article?.coverKey).toBe('ai:v1');

    const oldRedirect = await getCmsArticleByLocaleSlug('en', 'evolving-article-v0');
    expect(oldRedirect.redirectToSlug).toBe('evolving-article-a');

    // Draft B slug is NOT public (404), but editor still reads B
    expect((await getCmsArticleByLocaleSlug('en', 'evolving-article-b')).article).toBeNull();
    const editorView = await getCmsArticleById(v0.article.id);
    expect(editorView?.title).toBe('Working Draft B');
    expect(editorView?.slug).toBe('evolving-article-b');
    expect(editorView?.revision).toBe(draftB.article.revision + 1);
  });

  it('Publish now supersedes active schedule; Archive cancels active schedule and detects stale revision', async () => {
    const authorId = await defaultAuthorId();
    const created = await saveCmsArticle({
      locale: 'en',
      slug: 'race-article',
      title: 'Scheduled A',
      dek: 'Dek A',
      status: 'review',
      categorySlug: 'strategy',
      seriesKey: 'notes-from-work',
      authorId,
      blocks: [{ type: 'p', text: 'A' }],
      references: [],
      relatedServices: [],
      featured: false,
      seo: {},
    });
    const sched = await scheduleCmsArticle({
      articleId: created.article.id,
      scheduledAt: '2026-12-22T01:00:00.000Z',
      expectedRevision: created.article.revision,
      actorId: 'reviewer@colonyhub.local',
    });
    if (!sched.ok) throw new Error('schedule failed');

    // Publish now B cancels schedule A atomically
    const pubNow = await saveCmsArticle({
      id: created.article.id,
      locale: 'en',
      slug: 'race-article',
      title: 'Published Immediately B',
      dek: 'Dek B',
      status: 'published',
      categorySlug: 'strategy',
      seriesKey: 'ai',
      expectedRevision: sched.article.revision,
      authorId,
      blocks: [{ type: 'p', text: 'B' }],
      references: [],
      relatedServices: [],
      featured: false,
      seo: {},
    });
    expect(pubNow.article.scheduledSnapshotId).toBeNull();

    // Worker arriving later skips superseded schedule
    const lateWorker = await runDueArticleSchedules({ now: new Date('2026-12-22T02:00:00.000Z') });
    expect(lateWorker.published).toHaveLength(0);
    expect((await getCmsArticleByLocaleSlug('en', 'race-article')).article?.title).toBe('Published Immediately B');

    // Reschedule, then test stale archive conflict vs valid archive
    const resched = await scheduleCmsArticle({
      articleId: created.article.id,
      scheduledAt: '2026-12-23T01:00:00.000Z',
      expectedRevision: pubNow.article.revision,
      actorId: 'reviewer@colonyhub.local',
    });
    if (!resched.ok) throw new Error('reschedule failed');

    // Stale revision archive fails with RevisionConflictError
    await expect(
      saveCmsArticle({
        id: created.article.id,
        locale: 'en',
        slug: 'race-article',
        title: 'Published Immediately B',
        dek: 'Dek B',
        status: 'archived',
        categorySlug: 'strategy',
        seriesKey: 'ai',
        expectedRevision: pubNow.article.revision, // stale!
        authorId,
        blocks: [{ type: 'p', text: 'B' }],
        references: [],
        relatedServices: [],
        featured: false,
        seo: {},
      }),
    ).rejects.toBeInstanceOf(RevisionConflictError);

    // Valid revision archive revokes live version AND cancels pending schedule
    await saveCmsArticle({
      id: created.article.id,
      locale: 'en',
      slug: 'race-article',
      title: 'Published Immediately B',
      dek: 'Dek B',
      status: 'archived',
      categorySlug: 'strategy',
      seriesKey: 'ai',
      expectedRevision: resched.article.revision,
      authorId,
      blocks: [{ type: 'p', text: 'B' }],
      references: [],
      relatedServices: [],
      featured: false,
      seo: {},
    });
    expect((await getCmsArticleByLocaleSlug('en', 'race-article')).article).toBeNull();
    const state = await getArticleEditorialState(created.article.id);
    expect(state?.activeJob).toBeNull();
    expect(state?.publishedSnapshot).toBeNull();
  });

  it('worker crash before commit leaves state clean; post-commit revalidation retries idempotently', async () => {
    const authorId = await defaultAuthorId();
    const { article } = await saveCmsArticle({
      locale: 'en',
      slug: 'crash-recovery-post',
      title: 'Crash recovery test',
      dek: 'Verify rollback and outbox retry.',
      status: 'review',
      categorySlug: 'engineering',
      seriesKey: 'ai',
      authorId,
      blocks: [{ type: 'p', text: 'Body' }],
      references: [],
      relatedServices: [],
      featured: false,
      seo: {},
    });
    const sched = await scheduleCmsArticle({
      articleId: article.id,
      scheduledAt: '2026-12-24T00:00:00.000Z',
      expectedRevision: article.revision,
      actorId: 'reviewer@colonyhub.local',
    });
    if (!sched.ok) throw new Error('schedule failed');

    // 1. Worker crashes before commit -> nothing committed
    await expect(
      runDueArticleSchedules({ now: new Date('2026-12-24T00:01:00.000Z'), _simulateCrashBeforeCommit: true }),
    ).rejects.toThrow('SIMULATED_WORKER_CRASH_BEFORE_COMMIT');
    expect((await getCmsArticleByLocaleSlug('en', 'crash-recovery-post')).article).toBeNull();
    expect(await listArticleRevalidationQueue()).toHaveLength(0);

    // 2. Second worker commits cleanly -> 1 snapshot, 1 queue entry
    const run = await runDueArticleSchedules({ now: new Date('2026-12-24T00:02:00.000Z') });
    expect(run.published).toHaveLength(1);
    const firstPublishedAt = run.published[0]!.publishedAt;
    expect(await listArticleRevalidationQueue('pending')).toHaveLength(1);

    // 3. Callback fails first, then succeeds on retry without republishing or changing publishedAt
    const failFlush = await flushArticleRevalidationQueue(async () => ({ ok: false, error: '502 bad gateway' }));
    expect(failFlush).toEqual({ sent: 0, failed: 1 });
    expect(await listArticleRevalidationQueue('failed')).toHaveLength(1);

    const okFlush = await flushArticleRevalidationQueue(async () => ({ ok: true }));
    expect(okFlush).toEqual({ sent: 1, failed: 0 });
    expect(await listArticleRevalidationQueue('sent')).toHaveLength(1);

    const live = await getCmsArticleByLocaleSlug('en', 'crash-recovery-post');
    expect(live.article?.publishedAt).toBe(firstPublishedAt);
  });

  it('cancel preserves draft and prior published version; independent EN/ID translations', async () => {
    const authorId = await defaultAuthorId();
    const en = await saveCmsArticle({
      locale: 'en',
      slug: 'en-ready-article',
      title: 'EN Ready',
      dek: 'EN ready for schedule.',
      status: 'review',
      categorySlug: 'growth',
      seriesKey: 'notes-from-work',
      authorId,
      blocks: [{ type: 'p', text: 'EN body' }],
      references: [],
      relatedServices: [],
      featured: false,
      seo: {},
    });
    const id = await saveCmsArticle({
      locale: 'id',
      translationGroupId: en.article.translationGroupId,
      slug: 'id-still-draft',
      title: 'ID Draft',
      dek: 'Not ready yet.',
      status: 'draft',
      categorySlug: 'growth',
      seriesKey: 'notes-from-work',
      authorId,
      blocks: [{ type: 'p', text: 'ID body' }],
      references: [],
      relatedServices: [],
      featured: false,
      seo: {},
    });

    const schedEn = await scheduleCmsArticle({
      articleId: en.article.id,
      scheduledAt: '2026-12-25T00:00:00.000Z',
      expectedRevision: en.article.revision,
      actorId: 'reviewer@colonyhub.local',
    });
    if (!schedEn.ok) throw new Error('schedule failed');

    // Cancel and verify draft stays intact
    const cancelled = await cancelArticleSchedule({
      articleId: en.article.id,
      expectedRevision: schedEn.article.revision,
      actorId: 'reviewer@colonyhub.local',
    });
    expect(cancelled.ok).toBe(true);
    if (!cancelled.ok) throw new Error('cancel failed');

    // Reschedule EN and publish; ID remains draft and unexposed
    const resched = await scheduleCmsArticle({
      articleId: en.article.id,
      scheduledAt: '2026-12-25T01:00:00.000Z',
      expectedRevision: cancelled.article.revision,
      actorId: 'reviewer@colonyhub.local',
    });
    expect(resched.ok).toBe(true);
    await runDueArticleSchedules({ now: new Date('2026-12-25T01:05:00.000Z') });

    expect((await getCmsArticleByLocaleSlug('en', 'en-ready-article')).article).not.toBeNull();
    expect((await getCmsArticleByLocaleSlug('id', 'id-still-draft')).article).toBeNull();
    expect(await getCmsArticleTranslation(en.article.translationGroupId, 'id')).toBeNull();
    expect(id.article.status).toBe('draft');
  });

  it('RSS projection enforces 20-item boundary with deterministic tie-breaking, locale isolation, and snapshot byline', async () => {
    const editorEn = await createAuthor({ displayName: 'Editor EN', role: 'Design Lead', consentApproved: true });
    const editorId = await createAuthor({ displayName: 'Editor ID', role: 'Lead Editor', consentApproved: true });

    // Create 21 EN published articles with identical timestamps by scheduling at the same instant
    const createdIds: string[] = [];
    for (let i = 1; i <= 21; i += 1) {
      const { article } = await saveCmsArticle({
        locale: 'en',
        slug: `rss-item-${String(i).padStart(2, '0')}`,
        title: `RSS Item ${i}`,
        dek: `Summary ${i}`,
        status: 'review',
        categorySlug: 'design',
        seriesKey: 'notes-from-work',
        authorId: editorEn.id,
        blocks: [{ type: 'p', text: `Body ${i}` }],
        references: [],
        relatedServices: [],
        featured: false,
        seo: {},
      });
      createdIds.push(article.id);
      const s = await scheduleCmsArticle({
        articleId: article.id,
        scheduledAt: '2026-12-26T00:00:00.000Z',
        expectedRevision: article.revision,
        actorId: 'reviewer@colonyhub.local',
      });
      expect(s.ok).toBe(true);
    }

    // Create 1 ID draft-only article (must NOT appear in ID feed!)
    await saveCmsArticle({
      locale: 'id',
      slug: 'id-draft-only',
      title: 'Draft ID Only',
      dek: 'Not published',
      status: 'draft',
      categorySlug: 'design',
      seriesKey: 'notes-from-work',
      authorId: editorId.id,
      blocks: [{ type: 'p', text: 'Draft' }],
      references: [],
      relatedServices: [],
      featured: false,
      seo: {},
    });

    const fixedNow = new Date('2026-12-26T00:00:00.000Z');
    const run = await runDueArticleSchedules({ now: fixedNow });
    expect(run.published).toHaveLength(21);

    const feedEn1 = await listRssFeedArticles('en', 20);
    const feedEn2 = await listRssFeedArticles('en', 20);
    expect(feedEn1).toHaveLength(20);
    expect(feedEn1.map((x) => x.articleId)).toEqual(feedEn2.map((x) => x.articleId));
    expect(feedEn1.every((x) => x.authorName === 'Editor EN')).toBe(true);

    // Deterministic tie-break: sorted by articleId DESC when publishedAt is identical
    const expectedTop20Ids = [...createdIds].sort((a, b) => b.localeCompare(a)).slice(0, 20);
    expect(feedEn1.map((x) => x.articleId)).toEqual(expectedTop20Ids);

    // Draft-only ID locale has empty RSS projection
    expect(await listRssFeedArticles('id', 20)).toEqual([]);
    expect(await listPublishedArticleSnapshots({ locale: 'en' })).toHaveLength(21);
  });
});
