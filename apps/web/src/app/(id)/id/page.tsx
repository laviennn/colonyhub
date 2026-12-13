import type { Metadata } from 'next';
import { HomePageView, buildHomeMetadata } from '@/views/HomePageView';

export async function generateMetadata(): Promise<Metadata> {
  return buildHomeMetadata('id');
}

export default function IdHomePage() {
  return <HomePageView locale="id" />;
}
