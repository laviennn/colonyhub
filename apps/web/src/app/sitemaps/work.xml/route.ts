import { alternateUrls, canonicalUrl } from '@colonyhub/content';
import { renderUrlSet, xmlResponse, type SitemapUrlEntry } from '@/lib/sitemap-xml';
import { listWork } from '@/lib/work';

export const dynamic = 'force-dynamic';

/** The Work pages, which are always there in both languages. Without published work there is no such file. */
export async function GET() {
  const work = await listWork('en');
  if (!work[0]) return new Response(null, { status: 404 });
  const pages = [{ path: '/work', lastmod: work[0].publishedAt }, ...work.map(({ slug, publishedAt }) => ({ path: `/work/${slug}`, lastmod: publishedAt }))];
  const entries = pages.flatMap(({ path, lastmod }): SitemapUrlEntry[] => {
    const alternates = alternateUrls(path);
    return [
      { loc: canonicalUrl('en', path), lastmod, alternates },
      { loc: canonicalUrl('id', path), lastmod, alternates },
    ];
  });
  return xmlResponse(renderUrlSet(entries));
}
