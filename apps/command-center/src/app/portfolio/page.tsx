import type { Metadata } from 'next';
import { listPortfolio, listShowcaseProjects, listTestimonials } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { BusinessScreen } from '@/components/business/shared';
import { PortfolioList } from '@/components/business/showcase/PortfolioList';
import { ShowcaseTabs } from '@/components/business/showcase/ShowcaseTabs';
import { TestimonialList } from '@/components/business/showcase/TestimonialList';
import { businessPage } from '@/lib/business-page';
import { getPublicWebUrl } from '@/lib/revalidate-web';

export const metadata: Metadata = { title: 'Portofolio | colonyhub' };

type Props = { searchParams: Promise<{ tab?: string | string[]; project?: string | string[] }> };

/**
 * `?tab=testimoni` shows the testimonials. `?project=` opens the form of that tab for the project: new work
 * or a request for a testimonial.
 */
export default businessPage<Props>({ menu: 'portfolio', action: 'view' }, async ({ searchParams }, { user, can }) => {
  const { tab, project } = await searchParams;
  const startWith = typeof project === 'string' ? project : null;
  return (
    <AppShell user={user}>
      <BusinessScreen>
        {tab === 'testimoni' ? (
          <TestimonialList
            initial={await listTestimonials()}
            projects={can('portfolio', 'publish') ? await listShowcaseProjects() : null}
            startWith={startWith}
            webUrl={getPublicWebUrl()}
            tabs={<ShowcaseTabs current="testimonials" />}
          />
        ) : (
          <PortfolioList
            initial={await listPortfolio()}
            projects={can('portfolio', 'create') ? await listShowcaseProjects() : null}
            startWith={startWith}
            tabs={<ShowcaseTabs current="portfolio" />}
          />
        )}
      </BusinessScreen>
    </AppShell>
  );
});
