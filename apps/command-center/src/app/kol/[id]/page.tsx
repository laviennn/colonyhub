import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { todayJakarta } from '@colonyhub/content/business';
import { getKol, moneyView } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { KolDetail } from '@/components/business/kol/KolDetail';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';
import { kolAccess } from '@/lib/kol-access';

/** Never the name of the creator: titles end up in the history of the browser and in screen shares. */
export const metadata: Metadata = { title: 'Creator | colonyhub' };

type Props = { params: Promise<{ id: string }> };

export default businessPage<Props>({ menu: 'kol', action: 'view' }, async ({ params }, { user, can }) => {
  const detail = await getKol((await params).id);
  if (!detail) notFound();
  const access = kolAccess(can);
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <KolDetail
          detail={moneyView(detail, access.money)}
          isAnonymized={detail.kol.anonymizedAt !== null}
          today={todayJakarta()}
          access={access}
        />
      </BusinessScreen>
    </AppShell>
  );
});
