import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { todayJakarta } from '@colonyhub/content/business';
import { getBusinessProfile, getReport } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { letterheadOf } from '@/components/business/print/letterhead';
import { PrintStage } from '@/components/business/print/PrintStage';
import { ReportPrint } from '@/components/business/reports/ReportPrint';
import { BusinessScreen } from '@/components/business/shared/BusinessScreen';
import { businessPage } from '@/lib/business-page';

export const metadata: Metadata = { title: 'Print report | colonyhub' };

type Props = { params: Promise<{ id: string }> };

export default businessPage<Props>({ menu: 'reports', action: 'view' }, async ({ params }, { user }) => {
  const [detail, profile] = await Promise.all([getReport((await params).id), getBusinessProfile()]);
  if (!detail) notFound();
  const { report, clientName, projectName } = detail;
  const { letterhead, missing } = letterheadOf(profile, report.locale);
  const isDraft = report.status === 'draft';
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <PrintStage
          back={{ href: `/reports/${report.id}`, label: 'Back to report' }}
          missing={missing}
          canFillProfile={user.isSuperAdmin}
          notices={isDraft ? <p className="cc-alert">This report is still a draft. The mark is printed too.</p> : null}
        >
          <ReportPrint
            snapshot={{
              clientName,
              projectName,
              period: report.period,
              sharedOn: report.sharedAt && todayJakarta(report.sharedAt),
              content: report.contentJson,
            }}
            isDraft={isDraft}
            locale={report.locale}
            letterhead={letterhead}
          />
        </PrintStage>
      </BusinessScreen>
    </AppShell>
  );
});
