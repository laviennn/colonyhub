import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getClientName, isUuid } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { NewInvoiceForm } from '@/components/business/finance/InvoiceEditor';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';

export const metadata: Metadata = { title: 'Buat invoice | colonyhub' };

type Props = { searchParams: Promise<{ klien?: string | string[]; proyek?: string | string[] }> };
const one = (value: string | string[] | undefined) => (typeof value === 'string' && isUuid(value) ? value : '');

export default businessPage<Props>({ menu: 'finance', action: 'create' }, async ({ searchParams }, { user, can }) => {
  if (!can('finance', 'view')) notFound();
  const { klien, proyek } = await searchParams;
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <NewInvoiceForm
          client={await getClientName(one(klien))}
          projectId={one(proyek)}
          seeClients={can('clients', 'view')}
        />
      </BusinessScreen>
    </AppShell>
  );
});
