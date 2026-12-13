import {
  RSS_FEED_MAX_ITEMS,
  getCategoryName,
  serializeInsightsRss,
} from '@colonyhub/content';
import { listRssFeedArticles } from '@colonyhub/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const rows = await listRssFeedArticles('en', RSS_FEED_MAX_ITEMS);
  const xml = serializeInsightsRss({
    locale: 'en',
    items: rows.map((row) => ({
      articleId: row.articleId,
      locale: 'en',
      slug: row.slug,
      title: row.title,
      dek: row.dek,
      authorName: row.authorName,
      categoryName: getCategoryName(row.categorySlug, 'en'),
      seriesKey: row.seriesKey,
      coverKey: row.coverKey,
      publishedAt: row.publishedAt,
    })),
  });

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
