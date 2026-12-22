import type { Metadata } from 'next';
import { todayJakarta } from '@colonyhub/content/business';
import { leadSourceFunnel, listClients, listLeads, listPeople } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { ClientList } from '@/components/business/clients/ClientList';
import { ClientsHead } from '@/components/business/clients/ClientsHead';
import { LeadBoard } from '@/components/business/clients/LeadBoard';
import { LeadFunnel } from '@/components/business/clients/LeadFunnel';
import { clientTab } from '@/components/business/clients/tabs';
import type { ClientAccess } from '@/components/business/clients/types';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';
import { recentMonths } from '@/lib/periods';

export const metadata: Metadata = { title: 'Prospek & Klien | colonyhub' };

type Props = { searchParams: Promise<{ bagian?: string | string[] }> };
type TabProps = { access: ClientAccess };

export default businessPage<Props>({ menu: 'clients', action: 'view' }, async ({ searchParams }, { user, can }) => {
  const tab = clientTab((await searchParams).bagian);
  const access: ClientAccess = {
    create: can('clients', 'create'),
    edit: can('clients', 'edit'),
    delete: can('clients', 'delete'),
  };
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <ClientsHead canCreate={access.create} />
        {tab === 'klien' ? <ClientsTab access={access} /> : <LeadsTab access={access} />}
      </BusinessScreen>
    </AppShell>
  );
});

async function LeadsTab({ access }: TabProps) {
  const months = recentMonths();
  const [leads, people, rows] = await Promise.all([listLeads(), listPeople(), leadSourceFunnel(months)]);
  return (
    <>
      <LeadBoard initial={leads} people={people} today={todayJakarta()} access={access} />
      <LeadFunnel {...months} rows={rows} />
    </>
  );
}

async function ClientsTab({ access }: TabProps) {
  const [clients, people] = await Promise.all([listClients(), listPeople()]);
  return <ClientList initial={clients} people={people} today={todayJakarta()} access={access} />;
}
