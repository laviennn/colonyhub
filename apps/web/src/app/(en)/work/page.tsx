import type { Metadata } from 'next';
import { WorkPageView, buildWorkMetadata } from '@/views/WorkPageView';

export async function generateMetadata(): Promise<Metadata> {
  return buildWorkMetadata('en');
}

export default function EnWorkPage() {
  return <WorkPageView locale="en" />;
}
