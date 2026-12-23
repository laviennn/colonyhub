import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getBusinessProfile, getClient, getInvoice } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { InvoicePrint } from '@/components/business/finance/InvoicePrint';
import { letterheadOf } from '@/components/business/print/letterhead';
import { PrintStage } from '@/components/business/print/PrintStage';
import { BusinessScreen } from '@/components/business/shared/BusinessScreen';
import { businessPage } from '@/lib/business-page';

/** The document has a title of its own, with its number. */
export const metadata: Metadata = { title: 'Print invoice | colonyhub' };

type Props = { params: Promise<{ id: string }> };

/** Issued, it prints what was stored at that moment. A draft prints what it would be now, marked as a draft. */
export default businessPage<Props>({ menu: 'finance', action: 'view' }, async ({ params }, { user }) => {
  const detail = await getInvoice((await params).id);
  if (!detail) notFound();
  const { invoice, projectName } = detail;
  const { billingSnapshot: snapshot, locale } = invoice;
  const [profile, owner] = snapshot ? [null, null] : await Promise.all([getBusinessProfile(), getClient(invoice.clientId)]);
  const { letterhead, missing } = letterheadOf(
    snapshot ? { ...snapshot.issuer, documentFooter: { id: snapshot.footer, en: snapshot.footer } } : profile,
    locale,
  );
  const client = owner?.client;
  const billing = snapshot ?? {
    client: {
      name: client?.billingName ?? client?.name ?? detail.clientName,
      address: client?.billingAddress ?? null,
      taxId: client?.taxId ?? null,
    },
    bankAccounts: profile?.bankAccounts ?? [],
    projectName,
  };
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <PrintStage
          back={{ href: `/finance/invoices/${invoice.id}`, label: 'Back to invoice' }}
          // What an issued invoice lacks cannot be added any more.
          missing={snapshot ? [] : [...missing, ...(billing.bankAccounts.length === 0 ? ['bank account'] : [])]}
          canFillProfile={user.isSuperAdmin}
          notices={
            invoice.status === 'draft' ? (
              <p className="cc-alert">This is a preview of the draft. Issue the invoice before you send it to the client.</p>
            ) : null
          }
        >
          <InvoicePrint invoice={invoice} billing={billing} letterhead={letterhead} />
        </PrintStage>
      </BusinessScreen>
    </AppShell>
  );
});
