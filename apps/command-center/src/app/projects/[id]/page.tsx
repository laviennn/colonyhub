import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { todayJakarta } from '@colonyhub/content/business';
import { getClient, getProject, getProjectProfit, listAssignees, moneyView } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { ProjectDetailView } from '@/components/business/projects/ProjectDetailView';
import { asJson } from '@/components/business/proposals/types';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';
import { getPublicWebUrl } from '@/lib/revalidate-web';

/** Never the name or the client: titles end up in the history of the browser and in screen shares. */
export const metadata: Metadata = { title: 'Project | colonyhub' };

/** `?bagian=milestone` opens that part, for a link from a reminder. */
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ bagian?: string | string[] }> };

export default businessPage<Props>({ menu: 'projects', action: 'view' }, async ({ params, searchParams }, { user, can }) => {
  const today = todayJakarta();
  const detail = await getProject((await params).id);
  if (!detail) notFound();
  const canSeeClient = can('clients', 'view');
  const money = can('finance', 'view');
  const [assignees, client, profit] = await Promise.all([
    listAssignees(today),
    canSeeClient ? getClient(detail.project.clientId) : null,
    money ? getProjectProfit(detail.project.id) : null,
  ]);
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <ProjectDetailView
          detail={asJson(moneyView(detail, money))}
          assignees={moneyView(assignees.items, money)}
          whatsappDigits={client?.contacts.find(({ isPrimary }) => isPrimary)?.whatsappDigits ?? null}
          canSeeClient={canSeeClient}
          canSeeProposal={can('proposals', 'view')}
          today={today}
          startsWithMilestones={(await searchParams).bagian === 'milestone'}
          profit={profit}
          canBill={money && can('finance', 'create')}
          webUrl={getPublicWebUrl()}
          next={{
            report: can('reports', 'create'),
            work: can('portfolio', 'create'),
            testimonial: can('portfolio', 'publish'),
          }}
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
