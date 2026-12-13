import type { Metadata } from 'next';
import { ApproachPageView, buildApproachMetadata } from '@/views/ApproachPageView';

export async function generateMetadata(): Promise<Metadata> {
  return buildApproachMetadata('en');
}

export default function EnApproachPage() {
  return <ApproachPageView locale="en" />;
}
