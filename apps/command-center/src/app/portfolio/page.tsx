import type { Metadata } from 'next';
import { listPortfolio, listShowcaseProjects } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { BusinessScreen } from '@/components/business/shared';
import { PortfolioList } from '@/components/business/showcase/PortfolioList';
import { ShowcaseTabs } from '@/components/business/showcase/ShowcaseTabs';
import { businessPage } from '@/lib/business-page';

export const metadata: Metadata = { title: 'Portofolio | colonyhub' };

type Props = { searchParams: Promise<{ project?: string | string[] }> };

/** `?project=` opens the form for new work from that project. */
export default businessPage<Props>({ menu: 'portfolio', action: 'view' }, async ({ searchParams }, { user, can }) => {
  const { project } = await searchParams;
  const [initial, projects] = await Promise.all([listPortfolio(), can('portfolio', 'create') ? listShowcaseProjects() : null]);
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <PortfolioList
          initial={initial}
          projects={projects}
          startWith={typeof project === 'string' ? project : null}
          tabs={<ShowcaseTabs current="portfolio" />}
        />
      </BusinessScreen>
    </AppShell>
  );
});
