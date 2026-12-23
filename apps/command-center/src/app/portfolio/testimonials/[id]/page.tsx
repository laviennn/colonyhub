import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTestimonial } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { asJson } from '@/components/business/proposals/types';
import { BusinessScreen } from '@/components/business/shared';
import { TestimonialView } from '@/components/business/showcase/TestimonialView';
import { businessPage } from '@/lib/business-page';
import { getPublicWebUrl } from '@/lib/revalidate-web';

export const metadata: Metadata = { title: 'Testimonials | colonyhub' };

type Props = { params: Promise<{ id: string }> };

export default businessPage<Props>({ menu: 'portfolio', action: 'view' }, async ({ params }, { user, can }) => {
  const detail = await getTestimonial((await params).id);
  if (!detail) notFound();
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <TestimonialView
          detail={asJson(detail)}
          webUrl={getPublicWebUrl()}
          access={{ publish: can('portfolio', 'publish'), withdraw: can('portfolio', 'delete') }}
        />
      </BusinessScreen>
    </AppShell>
  );
});
