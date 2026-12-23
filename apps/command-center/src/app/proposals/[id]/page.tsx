import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { todayJakarta } from '@colonyhub/content/business';
import { getClient, getClientName, getProposal } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { ProposalView } from '@/components/business/proposals/ProposalView';
import { asJson } from '@/components/business/proposals/types';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';
import { getPublicWebUrl } from '@/lib/revalidate-web';

/** Never the title or the client: titles end up in the history of the browser and in screen shares. */
export const metadata: Metadata = { title: 'Proposal | colonyhub' };

type Props = { params: Promise<{ id: string }> };

export default businessPage<Props>({ menu: 'proposals', action: 'view' }, async ({ params }, { user, can }) => {
  const detail = await getProposal((await params).id);
  if (!detail) notFound();
  const { clientId } = detail.proposal;
  const [name, client] = await Promise.all([
    getClientName(clientId),
    can('clients', 'view') ? getClient(clientId) : null,
  ]);
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <ProposalView
          detail={asJson(detail)}
          client={
            client && {
              leads: client.leads.map(({ id, title }) => ({ id, title })),
              whatsappDigits: client.contacts.find(({ isPrimary }) => isPrimary)?.whatsappDigits ?? null,
            }
          }
          isAnonymized={name === null}
          today={todayJakarta()}
          webUrl={getPublicWebUrl()}
          access={{
            edit: can('proposals', 'edit'),
            publish: can('proposals', 'publish'),
            delete: can('proposals', 'delete'),
          }}
        />
      </BusinessScreen>
    </AppShell>
  );
});
