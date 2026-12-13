import type { Metadata } from 'next';
import { ServicesPageView, buildServicesMetadata } from '@/views/ServicesPageView';

export async function generateMetadata(): Promise<Metadata> {
  return buildServicesMetadata('en');
}

export default function EnServicesPage() {
  return <ServicesPageView locale="en" />;
}
