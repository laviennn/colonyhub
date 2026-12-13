import { resolveCoverAsset, toAbsoluteAssetUrl, type EditorialCoverKey, type EditorialSeriesKey } from './editorial-series';
import { canonicalUrl, type Locale } from './locales';

export const RSS_FEED_MAX_ITEMS = 20;

export type RssFeedItemInput = {
  articleId: string;
  locale: Locale;
  slug: string;
  title: string;
  dek: string;
  authorName: string;
  categoryName: string;
  seriesKey?: EditorialSeriesKey | string | null;
  coverKey?: EditorialCoverKey | string | null;
  publishedAt: string;
};

/** Escapes XML 1.0 special characters and strips invalid XML control chars. */
export function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatRssDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return new Date(0).toUTCString();
  }
  return date.toUTCString();
}

export function buildArticleGuid(articleId: string): string {
  return `urn:colonyhub:article:${articleId}`;
}

export function getRssFeedPath(locale: Locale): string {
  return locale === 'id' ? '/id/insights/feed.xml' : '/insights/feed.xml';
}

export function getRssFeedTitle(locale: Locale): string {
  return locale === 'id' ? 'colonyhub Insights (Bahasa Indonesia)' : 'colonyhub Insights';
}

export function serializeInsightsRss(options: {
  locale: Locale;
  items: readonly RssFeedItemInput[];
  lastBuildDate?: string;
}): string {
  const { locale } = options;
  const selfUrl = canonicalUrl(locale, '/insights/feed.xml');
  const channelLink = canonicalUrl(locale, '/insights');
  const title = getRssFeedTitle(locale);
  const description =
    locale === 'id'
      ? 'Catatan kerja, panduan engineering, desain, AI, dan growth dari tim colonyhub.'
      : 'Field notes, engineering, design, AI, and growth guides from the colonyhub studio.';

  const bounded = options.items.slice(0, RSS_FEED_MAX_ITEMS);
  const latestDate = options.lastBuildDate ?? bounded[0]?.publishedAt;

  const itemXml = bounded
    .map((item) => {
      const link = canonicalUrl(item.locale, `/insights/${item.slug}`);
      const guid = buildArticleGuid(item.articleId);
      const cover = resolveCoverAsset({ coverKey: item.coverKey, seriesKey: item.seriesKey });
      const thumbUrl = toAbsoluteAssetUrl(cover.socialJpeg.path);
      return [
        '    <item>',
        `      <title>${escapeXml(item.title)}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid isPermaLink="false">${escapeXml(guid)}</guid>`,
        `      <description>${escapeXml(item.dek)}</description>`,
        `      <dc:creator>${escapeXml(item.authorName)}</dc:creator>`,
        `      <category>${escapeXml(item.categoryName)}</category>`,
        `      <pubDate>${escapeXml(formatRssDate(item.publishedAt))}</pubDate>`,
        `      <media:thumbnail url="${escapeXml(thumbUrl)}" width="${cover.socialJpeg.width}" height="${cover.socialJpeg.height}" />`,
        '    </item>',
      ].join('\n');
    })
    .join('\n');

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">',
    '  <channel>',
    `    <title>${escapeXml(title)}</title>`,
    `    <link>${escapeXml(channelLink)}</link>`,
    `    <description>${escapeXml(description)}</description>`,
    `    <language>${locale === 'id' ? 'id-ID' : 'en-US'}</language>`,
    `    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml" />`,
    ...(latestDate ? [`    <lastBuildDate>${escapeXml(formatRssDate(latestDate))}</lastBuildDate>`] : []),
    ...(itemXml ? [itemXml] : []),
    '  </channel>',
    '</rss>',
  ];

  return `${lines.join('\n')}\n`;
}
