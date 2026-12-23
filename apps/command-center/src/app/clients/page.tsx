import type { Metadata } from 'next';
import { todayJakarta } from '@colonyhub/content/business';
import { leadSourceFunnel, listClients, listLeads, listPeople, listRenewals, listRetainerContracts } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { ClientList } from '@/components/business/clients/ClientList';
import { ClientsHead } from '@/components/business/clients/ClientsHead';
import { LeadBoard } from '@/components/business/clients/LeadBoard';
import { LeadFunnel } from '@/components/business/clients/LeadFunnel';
import { RenewalList } from '@/components/business/clients/Renewals';
import { clientTab, type ClientTab } from '@/components/business/clients/tabs';
import type { ClientAccess } from '@/components/business/clients/types';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';
import { recentMonths } from '@/lib/periods';

export const metadata: Metadata = { title: 'Leads & Clients | colonyhub' };

type Props = { searchParams: Promise<{ bagian?: string | string[]; prospek?: string | string[] }> };
type TabProps = { access: ClientAccess; leadId?: string };

export default businessPage<Props>({ menu: 'clients', action: 'view' }, async ({ searchParams }, { user, can }) => {
  const { bagian, prospek } = await searchParams;
  const Tab = TABS[clientTab(bagian)];
  const access: ClientAccess = {
    create: can('clients', 'create'),
    edit: can('clients', 'edit'),
    delete: can('clients', 'delete'),
    createProposal: can('proposals', 'create'),
    createInvoice: can('finance', 'create'),
  };
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <ClientsHead canCreate={access.create} />
        <Tab access={access} leadId={typeof prospek === 'string' ? prospek : undefined} />
      </BusinessScreen>
    </AppShell>
  );
});

async function LeadsTab({ access, leadId }: TabProps) {
  const months = recentMonths();
  const [leads, people, rows] = await Promise.all([listLeads(), listPeople(), leadSourceFunnel(months)]);
  return (
    <>
      <LeadBoard initial={leads} people={people} today={todayJakarta()} access={access} openedId={leadId} />
      <LeadFunnel {...months} rows={rows} />
    </>
  );
}

async function ClientsTab({ access }: TabProps) {
  const [clients, people] = await Promise.all([listClients(), listPeople()]);
  return <ClientList initial={clients} people={people} today={todayJakarta()} access={access} />;
}

async function RenewalsTab({ access }: TabProps) {
  const [renewals, clients, contracts] = await Promise.all([listRenewals(), listClients(), listRetainerContracts()]);
  return (
    <RenewalList
      initial={renewals}
      contracts={contracts}
      clientOptions={clients.items.map(({ id, name }) => [id, name] as const)}
      today={todayJakarta()}
      access={access}
    />
  );
}

const TABS: Record<ClientTab, (props: TabProps) => Promise<React.ReactElement>> = {
  prospek: LeadsTab,
  klien: ClientsTab,
  perpanjangan: RenewalsTab,
};
