import type { Metadata } from 'next';
import { todayJakarta } from '@colonyhub/content/business';
import { moneyView, teamLoad } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { asJson } from '@/components/business/proposals/types';
import { BusinessScreen } from '@/components/business/shared';
import { TeamList } from '@/components/business/team/TeamList';
import { businessPage } from '@/lib/business-page';

export const metadata: Metadata = { title: 'Team | colonyhub' };

export default businessPage({ menu: 'team', action: 'view' }, async (_props, { user, can }) => {
  const today = todayJakarta();
  const money = can('finance', 'view');
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <TeamList
          initial={asJson(moneyView(await teamLoad(today), money))}
          today={today}
          access={{
            create: can('team', 'create'),
            edit: can('team', 'edit'),
            delete: can('team', 'delete'),
            money,
          }}
        />
      </BusinessScreen>
    </AppShell>
  );
});
