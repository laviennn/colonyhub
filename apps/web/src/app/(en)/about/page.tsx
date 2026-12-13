import type { Metadata } from 'next';
import { AboutPageView, buildAboutMetadata } from '@/views/AboutPageView';

export async function generateMetadata(): Promise<Metadata> {
  return buildAboutMetadata('en');
}

export default function EnAboutPage() {
  return <AboutPageView locale="en" />;
}
