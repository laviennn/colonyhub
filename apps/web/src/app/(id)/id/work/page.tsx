import type { Metadata } from 'next';
import { WorkPageView, buildWorkMetadata } from '@/views/WorkPageView';

export async function generateMetadata(): Promise<Metadata> {
  return buildWorkMetadata('id');
}

export default function IdWorkPage() {
  return <WorkPageView locale="id" />;
}
