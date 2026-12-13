import type { Metadata } from 'next';
import { PrivacyPageView, buildPrivacyMetadata } from '@/views/PrivacyPageView';

export async function generateMetadata(): Promise<Metadata> {
  return buildPrivacyMetadata('en');
}

export default function EnPrivacyPage() {
  return <PrivacyPageView locale="en" />;
}
