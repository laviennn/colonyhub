import type { Metadata } from 'next';
import { getClientName, getLead } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { NewProposalForm } from '@/components/business/proposals/NewProposalForm';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';

export const metadata: Metadata = { title: 'Buat proposal | colonyhub' };

type Props = { searchParams: Promise<{ klien?: string | string[]; prospek?: string | string[] }> };
const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : '');

export default businessPage<Props>({ menu: 'proposals', action: 'create' }, async ({ searchParams }, { user, can }) => {
  const { klien, prospek } = await searchParams;
  const canSeeClients = can('clients', 'view');
  const [client, lead] = await Promise.all([
    getClientName(one(klien)),
    canSeeClients && prospek ? getLead(one(prospek)) : null,
  ]);
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <NewProposalForm
          client={client}
          lead={lead && lead.clientId === client?.id ? { id: lead.id, title: lead.title, units: lead.units } : null}
          canSeeClients={canSeeClients}
        />
      </BusinessScreen>
    </AppShell>
  );
});
