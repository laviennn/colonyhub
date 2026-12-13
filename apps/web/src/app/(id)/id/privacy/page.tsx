import type { Metadata } from 'next';
import { PrivacyPageView, buildPrivacyMetadata } from '@/views/PrivacyPageView';

export async function generateMetadata(): Promise<Metadata> {
  return buildPrivacyMetadata('id');
}

export default function IdPrivacyPage() {
  return <PrivacyPageView locale="id" />;
}
