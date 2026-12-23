import type { Metadata } from 'next';
import { WorkDetailPageView, buildWorkDetailMetadata } from '@/views/WorkDetailPageView';

type Props = { params: Promise<{ slug: string }> };

/** Each page is made when it is first asked for, and again after a change in the portfolio. */
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return buildWorkDetailMetadata('en', (await params).slug);
}

export default async function EnWorkDetailPage({ params }: Props) {
  return <WorkDetailPageView locale="en" slug={(await params).slug} />;
}
