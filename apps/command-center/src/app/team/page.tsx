import { AppShell } from '@/components/AppShell';
import { ModulePlaceholder } from '@/components/business/ModulePlaceholder';
import { businessPage } from '@/lib/business-page';

export default businessPage({ menu: 'team', action: 'view' }, async (_props, { user }) => (
  <AppShell user={user}>
    <ModulePlaceholder menu="team" phase={4} />
  </AppShell>
));
