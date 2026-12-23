import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { todayJakarta } from '@colonyhub/content/business';
import { getCampaign, moneyView } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { CampaignDetail } from '@/components/business/kol/CampaignDetail';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';
import { kolAccess } from '@/lib/kol-access';

/** Never the name of the campaign or its client, as on the page of a creator. */
export const metadata: Metadata = { title: 'Kampanye | colonyhub' };

type Props = { params: Promise<{ id: string }> };

export default businessPage<Props>({ menu: 'kol', action: 'view' }, async ({ params }, { user, can }) => {
  const detail = await getCampaign((await params).id);
  if (!detail) notFound();
  const access = kolAccess(can);
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <CampaignDetail detail={moneyView(detail, access.money)} today={todayJakarta()} access={access} />
      </BusinessScreen>
    </AppShell>
  );
});
