import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPortfolio } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { asJson } from '@/components/business/proposals/types';
import { BusinessScreen } from '@/components/business/shared';
import { PortfolioEditor } from '@/components/business/showcase/PortfolioEditor';
import { businessPage } from '@/lib/business-page';
import { getPublicWebUrl } from '@/lib/revalidate-web';

export const metadata: Metadata = { title: 'Portofolio | colonyhub' };

type Props = { params: Promise<{ id: string }> };

export default businessPage<Props>({ menu: 'portfolio', action: 'view' }, async ({ params }, { user, can }) => {
  const detail = await getPortfolio((await params).id);
  if (!detail) notFound();
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <PortfolioEditor
          detail={asJson(detail)}
          webUrl={getPublicWebUrl()}
          access={{ edit: can('portfolio', 'edit'), publish: can('portfolio', 'publish'), withdraw: can('portfolio', 'delete') }}
        />
      </BusinessScreen>
    </AppShell>
  );
});
