import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { todayJakarta } from '@colonyhub/content/business';
import { getClientName, getInvoice } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { InvoiceDetail } from '@/components/business/finance/InvoiceDetail';
import { asJson } from '@/components/business/proposals/types';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';
import { financeAccess } from '@/lib/finance-access';

/** Never the number or the client: titles end up in the history of the browser and in screen shares. */
export const metadata: Metadata = { title: 'Invoice | colonyhub' };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ periksa?: string | string[] }> };

export default businessPage<Props>({ menu: 'finance', action: 'view' }, async ({ params, searchParams }, { user, can }) => {
  const detail = await getInvoice((await params).id);
  if (!detail) notFound();
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <InvoiceDetail
          // A duplicate opens on the same address pattern, and must not take over what was typed here.
          key={detail.invoice.id}
          detail={asJson(detail)}
          isAnonymized={(await getClientName(detail.invoice.clientId)) === null}
          hasToCheck={(await searchParams).periksa === '1'}
          today={todayJakarta()}
          access={financeAccess(can)}
        />
      </BusinessScreen>
    </AppShell>
  );
});
