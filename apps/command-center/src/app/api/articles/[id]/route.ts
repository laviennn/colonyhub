import { NextResponse } from 'next/server';
import {
  isEditorialSeriesKey,
  isInsightCategory,
  normalizeArticleTags,
  type EditorialSeriesKey,
  type InsightCategorySlug,
  type RichTextBlock,
} from '@colonyhub/content';
import {
  RevisionConflictError,
  cancelArticleSchedule,
  flushArticleRevalidationQueue,
  getArticleEditorialState,
  getCmsArticleById,
  hasMenuPermission,
  saveCmsArticle,
  scheduleCmsArticle,
  type PublishStatus,
} from '@colonyhub/db';
import { isSameOriginMutation } from '@/lib/request-guard';
import { revalidatePublicWeb } from '@/lib/revalidate-web';
import { getCurrentUser } from '@/lib/session';

const VALID_STATUSES: PublishStatus[] = ['draft', 'review', 'published', 'archived'];

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!hasMenuPermission(user, 'insights', 'view')) {
    return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await params;
  const editorial = await getArticleEditorialState(id);
  if (!editorial) {
    return NextResponse.json({ ok: false, error: 'Article not found.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, ...editorial });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const existing = await getCmsArticleById(id);
  if (!existing) {
    return NextResponse.json({ ok: false, error: 'Article not found.' }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON.' }, { status: 400 });
  }

  const nextStatus: PublishStatus =
    typeof body.status === 'string' && VALID_STATUSES.includes(body.status as PublishStatus)
      ? (body.status as PublishStatus)
      : existing.status;

  if (!hasMenuPermission(user, 'insights', 'edit')) {
    return NextResponse.json(
      { ok: false, error: 'Forbidden: missing insights:edit permission.' },
      { status: 403 },
    );
  }

  // Publish / Archive actions require insights:publish. Saving a draft/review copy on an already
  // published article updates ONLY the working revision (never touches publishedSnapshotId).
  const involvesPublishBoundary = nextStatus === 'published' || nextStatus === 'archived';
  if (involvesPublishBoundary && !hasMenuPermission(user, 'insights', 'publish')) {
    return NextResponse.json(
      { ok: false, error: 'Forbidden: missing insights:publish permission.' },
      { status: 403 },
    );
  }

  const categorySlug: InsightCategorySlug =
    typeof body.categorySlug === 'string' && isInsightCategory(body.categorySlug)
      ? body.categorySlug
      : existing.categorySlug;

  const seriesKey: EditorialSeriesKey = isEditorialSeriesKey(body.seriesKey)
    ? body.seriesKey
    : existing.seriesKey;

  const tags = Array.isArray(body.tags) ? normalizeArticleTags(body.tags) : existing.tags;
  const expectedRevision =
    typeof body.expectedRevision === 'number' && Number.isInteger(body.expectedRevision)
      ? body.expectedRevision
      : undefined;

  try {
    const { article: updated, revalidationPaths } = await saveCmsArticle({
      id: existing.id,
      locale: existing.locale,
      translationGroupId: existing.translationGroupId,
      slug: typeof body.slug === 'string' && body.slug.trim() ? body.slug.trim() : existing.slug,
      title:
        typeof body.title === 'string' && body.title.trim() ? body.title.trim() : existing.title,
      dek: typeof body.dek === 'string' && body.dek.trim() ? body.dek.trim() : existing.dek,
      status: nextStatus,
      categorySlug,
      seriesKey,
      tags,
      expectedRevision,
      actorId: user.email,
      authorId:
        typeof body.authorId === 'string' && body.authorId.trim()
          ? body.authorId.trim()
          : existing.authorId,
      reviewerId: nextStatus === 'published' ? user.id : existing.reviewerId,
      blocks: Array.isArray(body.blocks) ? (body.blocks as RichTextBlock[]) : existing.blocks,
      references: Array.isArray(body.references)
        ? (body.references as Array<{ title: string; url: string }>)
        : existing.references,
      relatedServices: Array.isArray(body.relatedServices)
        ? body.relatedServices.filter((s): s is string => typeof s === 'string')
        : existing.relatedServices,
      featured: typeof body.featured === 'boolean' ? body.featured : existing.featured,
      seo: {
        title:
          body.seoTitle === null
            ? undefined
            : typeof body.seoTitle === 'string'
              ? body.seoTitle.trim() || undefined
              : existing.seo.title,
        description:
          body.seoDescription === null
            ? undefined
            : typeof body.seoDescription === 'string'
              ? body.seoDescription.trim() || undefined
              : existing.seo.description,
      },
    });

    if (revalidationPaths && revalidationPaths.length > 0) {
      await flushArticleRevalidationQueue((paths) => revalidatePublicWeb(paths));
    }

    const editorial = await getArticleEditorialState(updated.id);
    return NextResponse.json({ ok: true, article: updated, editorial });
  } catch (err) {
    if (err instanceof RevisionConflictError) {
      const editorial = await getArticleEditorialState(existing.id);
      return NextResponse.json(
        { ok: false, conflict: true, currentRevision: err.currentRevision, error: err.message, editorial },
        { status: 409 },
      );
    }
    const message = err instanceof Error ? err.message : 'Failed to update article.';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

/**
 * Scheduling actions on an article (`schedule` | `cancel_schedule`).
 * Strictly requires `insights:publish` and same-origin mutation header (OWASP A01/A06).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (!isSameOriginMutation(request)) {
    return NextResponse.json({ ok: false, error: 'Cross-origin requests are not allowed.' }, { status: 403 });
  }
  if (!hasMenuPermission(user, 'insights', 'publish')) {
    return NextResponse.json(
      { ok: false, error: 'Forbidden: missing insights:publish permission.' },
      { status: 403 },
    );
  }

  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON.' }, { status: 400 });
  }

  const action = body.action;
  const expectedRevision = body.expectedRevision;
  if (typeof expectedRevision !== 'number' || !Number.isInteger(expectedRevision)) {
    return NextResponse.json({ ok: false, error: 'expectedRevision is required.' }, { status: 400 });
  }

  if (action === 'schedule') {
    if (typeof body.scheduledAt !== 'string' || !body.scheduledAt.trim()) {
      return NextResponse.json({ ok: false, error: 'scheduledAt (ISO UTC) is required.' }, { status: 400 });
    }
    const res = await scheduleCmsArticle({
      articleId: id,
      scheduledAt: body.scheduledAt,
      expectedRevision,
      actorId: user.email,
      reviewerId: user.id,
    });
    if (!res.ok) {
      const status = res.reason === 'not_found' ? 404 : res.reason === 'conflict' ? 409 : 400;
      const editorial = res.reason === 'conflict' ? await getArticleEditorialState(id) : null;
      return NextResponse.json(
        { ok: false, conflict: res.reason === 'conflict', currentRevision: res.currentRevision, error: res.error, editorial },
        { status },
      );
    }
    const editorial = await getArticleEditorialState(id);
    return NextResponse.json({ ok: true, article: res.article, snapshot: res.snapshot, job: res.job, editorial });
  }

  if (action === 'cancel_schedule') {
    const res = await cancelArticleSchedule({
      articleId: id,
      expectedRevision,
      actorId: user.email,
    });
    if (!res.ok) {
      const status = res.reason === 'not_found' ? 404 : 409;
      const editorial = res.reason === 'conflict' ? await getArticleEditorialState(id) : null;
      return NextResponse.json(
        { ok: false, conflict: res.reason === 'conflict', currentRevision: res.currentRevision, error: res.error, editorial },
        { status },
      );
    }
    const editorial = await getArticleEditorialState(id);
    return NextResponse.json({ ok: true, article: res.article, cancelledJobId: res.cancelledJobId, editorial });
  }

  return NextResponse.json({ ok: false, error: 'Unknown scheduling action.' }, { status: 400 });
}
