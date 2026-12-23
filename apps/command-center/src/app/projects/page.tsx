import type { Metadata } from 'next';
import { todayJakarta } from '@colonyhub/content/business';
import { listAssignees, listProjectBoard, moneyView } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { ProjectBoard } from '@/components/business/projects/ProjectBoard';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';

export const metadata: Metadata = { title: 'Project | colonyhub' };

export default businessPage({ menu: 'projects', action: 'view' }, async (_props, { user, can }) => {
  const today = todayJakarta();
  const [board, assignees] = await Promise.all([listProjectBoard({}), listAssignees(today)]);
  const money = can('finance', 'view');
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <ProjectBoard
          initial={moneyView(board, money)}
          assignees={moneyView(assignees.items, money)}
          today={today}
          access={{
            create: can('projects', 'create'),
            edit: can('projects', 'edit'),
            publish: can('projects', 'publish'),
            delete: can('projects', 'delete'),
            money,
          }}
        />
      </BusinessScreen>
    </AppShell>
  );
});
