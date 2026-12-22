import { NextResponse } from 'next/server';
import { getCmsArticleById, hasMenuPermission, signPreviewToken } from '@colonyhub/db';
import { getPublicWebUrl } from '@/lib/revalidate-web';
import { requireApiUser } from '@/lib/session';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await requireApiUser();
  if (!session.ok) return session.response;
  if (!hasMenuPermission(session.user, 'insights', 'view')) {
    return NextResponse.json({ ok: false, error: 'Forbidden: missing insights:view permission.' }, { status: 403 });
  }

  const { id } = await params;
  const article = await getCmsArticleById(id);
  if (!article) {
    return NextResponse.json({ ok: false, error: 'Article not found.' }, { status: 404 });
  }

  const token = signPreviewToken({
    locale: article.locale,
    slug: article.slug,
  });

  const previewUrl = `${getPublicWebUrl()}/api/preview?token=${encodeURIComponent(token)}`;
  return NextResponse.json({ ok: true, previewUrl });
}
