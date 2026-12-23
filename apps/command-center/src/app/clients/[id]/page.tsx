import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { todayJakarta } from '@colonyhub/content/business';
import { getClient, isUuid, listInvoices, listPeople, listProposals, listRetainerContracts } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { ClientDetailView } from '@/components/business/clients/ClientDetailView';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';

/** Never the name of the client: titles end up in the history of the browser and in screen shares. */
export const metadata: Metadata = { title: 'Klien | colonyhub' };

type Props = { params: Promise<{ id: string }> };

export default businessPage<Props>({ menu: 'clients', action: 'view' }, async ({ params }, { user, can }) => {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const today = todayJakarta();
  const [detail, people, contracts, proposals, invoices] = await Promise.all([
    getClient(id),
    listPeople(),
    listRetainerContracts({ clientId: id }),
    can('proposals', 'view') ? listProposals({ clientId: id }) : null,
    can('finance', 'view') ? listInvoices({ clientId: id }, { today }) : null,
  ]);
  if (!detail) notFound();
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <ClientDetailView
          // Not needed here: LeadDetail reads the activities of a lead when it is opened.
          detail={{ ...detail, leads: detail.leads.map((lead) => ({ ...lead, activities: [] })) }}
          isAnonymized={detail.client.anonymizedAt !== null}
          people={people}
          today={today}
          contracts={contracts}
          proposals={proposals?.items ?? null}
          invoices={invoices?.items ?? null}
          access={{
            create: can('clients', 'create'),
            edit: can('clients', 'edit'),
            delete: can('clients', 'delete'),
            createProposal: can('proposals', 'create'),
            createInvoice: can('finance', 'create'),
          }}
        />
      </BusinessScreen>
    </AppShell>
  );
});
