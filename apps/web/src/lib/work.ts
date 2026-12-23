import { cache } from 'react';
import type { Locale } from '@colonyhub/content';
import type { PublicWorkDetail, PublicWorkItem } from '@colonyhub/content/business';
import { errorName, getPublishedWork, hasDatabaseUrl, hasPublishedWork, isBusinessSuiteEnabled, listPublishedWork } from '@colonyhub/db';

/*
 * Work that the client permitted. With the business switch off, or without a database, there is none, and
 * the site is what it was before there were Work pages.
 */

const isOn = () => isBusinessSuiteEnabled() && hasDatabaseUrl();
const logFailure = (error: unknown) =>
  console.error(`[work] ${JSON.stringify({ event: 'read_failed', name: errorName(error) })}`);

/** What the last successful read said, for when the database does not answer. */
let lastKnown = false;

/** For the menu of every page, so a failure may not break the page. */
export const siteHasWork = cache(async (): Promise<boolean> => {
  if (!isOn()) return false;
  try {
    lastKnown = await hasPublishedWork();
  } catch (error) {
    logFailure(error);
  }
  return lastKnown;
});

/**
 * A failure is thrown, because the page that was made before then stays in place. While the site is built
 * there is no such page, and a database that does not answer should not stop a release.
 */
async function read<T>(load: () => Promise<T>, nothing: T): Promise<T> {
  if (!isOn()) return nothing;
  try {
    return await load();
  } catch (error) {
    logFailure(error);
    if (process.env.NEXT_PHASE === 'phase-production-build') return nothing;
    throw new Error('Work could not be read.');
  }
}

export const listWork = cache((locale: Locale): Promise<PublicWorkItem[]> => read(() => listPublishedWork(locale), []));

export const getWork = cache(
  (locale: Locale, slug: string): Promise<PublicWorkDetail | null> => read(() => getPublishedWork(locale, slug), null),
);
