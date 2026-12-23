import type { Metadata } from 'next';
import { periodOf, shiftPeriod, todayJakarta } from '@colonyhub/content/business';
import { listReports, listShowcaseProjects } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { ReportList } from '@/components/business/reports/ReportList';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';

export const metadata: Metadata = { title: 'Laporan | colonyhub' };

type Props = { searchParams: Promise<{ project?: string | string[] }> };

/** `?project=` opens the form for a new report of that project. */
export default businessPage<Props>({ menu: 'reports', action: 'view' }, async ({ searchParams }, { user, can }) => {
  const { project } = await searchParams;
  const [initial, projects] = await Promise.all([listReports(), can('reports', 'create') ? listShowcaseProjects() : null]);
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <ReportList
          initial={initial}
          projects={projects}
          startWith={typeof project === 'string' ? project : null}
          lastMonth={shiftPeriod(periodOf(todayJakarta()), -1)}
        />
      </BusinessScreen>
    </AppShell>
  );
});
