import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { periodOf, shiftPeriod, todayJakarta } from '@colonyhub/content/business';
import { getReport, suggestReportMetrics } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { asJson } from '@/components/business/proposals/types';
import { ReportEditor } from '@/components/business/reports/ReportEditor';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';
import { getPublicWebUrl } from '@/lib/revalidate-web';

/** Never the client or the project: titles end up in the history of the browser and in screen shares. */
export const metadata: Metadata = { title: 'Laporan | colonyhub' };

type Props = { params: Promise<{ id: string }> };

export default businessPage<Props>({ menu: 'reports', action: 'view' }, async ({ params }, { user, can }) => {
  const detail = await getReport((await params).id);
  if (!detail) notFound();
  const { projectId, period } = detail.report;
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <ReportEditor
          detail={asJson(detail)}
          suggestions={can('reports', 'edit') ? await suggestReportMetrics(projectId, period) : []}
          lastMonth={shiftPeriod(periodOf(todayJakarta()), -1)}
          webUrl={getPublicWebUrl()}
          access={{ edit: can('reports', 'edit'), publish: can('reports', 'publish'), delete: can('reports', 'delete') }}
        />
      </BusinessScreen>
    </AppShell>
  );
});
