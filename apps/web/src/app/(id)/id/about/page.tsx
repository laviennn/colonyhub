import type { Metadata } from 'next';
import { AboutPageView, buildAboutMetadata } from '@/views/AboutPageView';

export async function generateMetadata(): Promise<Metadata> {
  return buildAboutMetadata('id');
}

export default function IdAboutPage() {
  return <AboutPageView locale="id" />;
}
