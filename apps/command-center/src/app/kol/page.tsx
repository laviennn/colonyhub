import type { Metadata } from 'next';
import { todayJakarta } from '@colonyhub/content/business';
import { listCampaigns, listKols, moneyView } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { CampaignList } from '@/components/business/kol/CampaignList';
import { KolList } from '@/components/business/kol/KolList';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';
import { kolAccess } from '@/lib/kol-access';

export const metadata: Metadata = { title: 'KOL & Creators | colonyhub' };

type Props = { searchParams: Promise<{ bagian?: string | string[] }> };

export default businessPage<Props>({ menu: 'kol', action: 'view' }, async ({ searchParams }, { user, can }) => {
  const access = kolAccess(can);
  const isCampaigns = (await searchParams).bagian === 'kampanye';
  return (
    <AppShell user={user}>
      <BusinessScreen>
        {isCampaigns ? (
          <CampaignList initial={moneyView(await listCampaigns(), access.money)} access={access} />
        ) : (
          <KolList initial={moneyView(await listKols(), access.money)} today={todayJakarta()} access={access} />
        )}
      </BusinessScreen>
    </AppShell>
  );
});
