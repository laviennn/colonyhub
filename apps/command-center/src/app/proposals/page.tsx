import { AppShell } from '@/components/AppShell';
import { ModulePlaceholder } from '@/components/business/ModulePlaceholder';
import { businessPage } from '@/lib/business-page';

export default businessPage({ menu: 'proposals', action: 'view' }, async (_props, { user }) => (
  <AppShell user={user}>
    <ModulePlaceholder menu="proposals" phase={3} />
  </AppShell>
));
