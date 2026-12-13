import type { Metadata } from 'next';
import { HomePageView, buildHomeMetadata } from '@/views/HomePageView';

export async function generateMetadata(): Promise<Metadata> {
  return buildHomeMetadata('en');
}

export default function EnHomePage() {
  return <HomePageView locale="en" />;
}
