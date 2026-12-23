import type { Metadata } from 'next';
import { listProposals } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { ProposalList } from '@/components/business/proposals/ProposalList';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';

export const metadata: Metadata = { title: 'Proposal | colonyhub' };

export default businessPage({ menu: 'proposals', action: 'view' }, async (_props, { user, can }) => (
  <AppShell user={user}>
    <BusinessScreen>
      <ProposalList initial={await listProposals()} canCreate={can('proposals', 'create')} />
    </BusinessScreen>
  </AppShell>
));
