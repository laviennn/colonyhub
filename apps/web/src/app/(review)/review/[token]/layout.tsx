import type { Metadata, Viewport } from 'next';
import { PRODUCTION_ORIGIN } from '@colonyhub/content';
import { REVIEW_COPY } from '@/components/review/copy';
import { ReviewShell } from '@/components/review/ReviewShell';
import { readReview } from '@/lib/review';
// The same files in the same order as LocaleShell, also the weights that are not used here. Next then cuts
// the styles of the public pages once, and not into five files. A font only loads when a text needs it.
import '@fontsource/sora/400.css';
import '@fontsource/sora/600.css';
import '@fontsource/sora/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@colonyhub/ui/styles/tokens.css';
import '@colonyhub/ui/styles/base.css';
import '@/components/review/review.css';

/*
 * The root layout is in this folder and not above it, because only here the link, and with it the
 * language of the page, is known.
 */

export const dynamic = 'force-dynamic';

export const viewport: Viewport = { themeColor: '#0B1230' };

type Props = { params: Promise<{ token: string }> };

async function localeOf({ params }: Props) {
  const review = await readReview((await params).token);
  return review.status === 'open' ? review.locale : null;
}

/** Messengers show this next to the link, so it says nothing about the client or the document. */
export async function generateMetadata(props: Props): Promise<Metadata> {
  const title = REVIEW_COPY[(await localeOf(props)) ?? 'en'].metaTitle;
  return {
    metadataBase: new URL(PRODUCTION_ORIGIN),
    title,
    openGraph: { title, siteName: 'colonyhub', images: ['/opengraph-image'] },
    twitter: { title, card: 'summary_large_image', images: ['/twitter-image'] },
    robots: { index: false, follow: false, noarchive: true },
    referrer: 'no-referrer',
    // Phones would turn amounts and proposal numbers into links to call.
    formatDetection: { telephone: false, date: false, address: false, email: false },
  };
}

export default async function ReviewLayout({ children, ...props }: Props & { children: React.ReactNode }) {
  return <ReviewShell locale={await localeOf(props)}>{children}</ReviewShell>;
}
