import type { Metadata } from 'next';
import { ApproachPageView, buildApproachMetadata } from '@/views/ApproachPageView';

export async function generateMetadata(): Promise<Metadata> {
  return buildApproachMetadata('id');
}

export default function IdApproachPage() {
  return <ApproachPageView locale="id" />;
}
