import type { Metadata } from 'next';
import { ServicesPageView, buildServicesMetadata } from '@/views/ServicesPageView';

export async function generateMetadata(): Promise<Metadata> {
  return buildServicesMetadata('id');
}

export default function IdServicesPage() {
  return <ServicesPageView locale="id" />;
}
