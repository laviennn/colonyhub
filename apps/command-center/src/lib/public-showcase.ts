import { flushPublicSync, hasDatabaseUrl, isBusinessSuiteEnabled, removeExpiredFiles } from '@colonyhub/db';
import { getFileStore } from './file-store';
import { notifyPublicSyncFailure } from './ops-alert';
import { revalidatePublicWeb } from './revalidate-web';

/** Every page can change with the first work or the last one, because of the menu. So the layout goes along. */
const PATHS = ['/work', '/id/work', '/sitemaps/work.xml', '/sitemap.xml', '/llms.txt'];
const MAX_FILES_NOW = 20;

/** Tells the site about changes to the portfolio and testimonials that it has not heard of yet. */
export async function syncPublicShowcase(): Promise<{ sent: number; failed: number }> {
  if (!hasDatabaseUrl() || !isBusinessSuiteEnabled()) return { sent: 0, failed: 0 };
  const result = await flushPublicSync(() => revalidatePublicWeb(PATHS, { layout: true }));
  await notifyPublicSyncFailure(result);
  return { sent: result.sent, failed: result.failed };
}

/**
 * For right after a change is stored. The site first, so that no page shows an image that is gone, then
 * the images. Nothing that goes wrong here undoes the change: the workers try both again.
 */
export async function afterShowcaseChange(): Promise<void> {
  try {
    await syncPublicShowcase();
    await removeExpiredFiles(new Date(), getFileStore(), { maxFiles: MAX_FILES_NOW, stopAt: Date.now() + 10_000 });
  } catch (error) {
    console.error(`[business] ${JSON.stringify({ job: 'after-showcase-change', name: error instanceof Error ? error.name : 'unknown' })}`);
  }
}
