import type { Metadata } from 'next';
import { CONTENT_STATUSES, periodOf, periodSchema, todayJakarta } from '@colonyhub/content/business';
import { getClient, LIST_LIMIT, listClientNames, listContentItems } from '@colonyhub/db';
import { AppShell } from '@/components/AppShell';
import { ContentCalendar } from '@/components/business/content/ContentCalendar';
import { BusinessScreen } from '@/components/business/shared';
import { businessPage } from '@/lib/business-page';
import { getPublicWebUrl } from '@/lib/revalidate-web';

export const metadata: Metadata = { title: 'Content Calendar | colonyhub' };

type Param = string | string[] | undefined;
type Props = { searchParams: Promise<{ bulan?: Param; klien?: Param; status?: Param }> };

export default businessPage<Props>({ menu: 'content-calendar', action: 'view' }, async ({ searchParams }, { user, can }) => {
  const { bulan, klien, status: wanted } = await searchParams;
  const today = todayJakarta();
  const period = periodSchema.safeParse(bulan).data ?? periodOf(today);
  const status = CONTENT_STATUSES.find((known) => known === wanted);
  // Null as well for a client that does not exist or was anonymized.
  const detail = typeof klien === 'string' ? await getClient(klien) : null;
  const client = detail && !detail.client.anonymizedAt ? detail.client : null;
  const [data, names] = await Promise.all([
    listContentItems({ period, clientId: client?.id, status, includeUnplanned: true }),
    listClientNames({ limit: LIST_LIMIT }),
  ]);
  const options = names.items.map(({ id, name }) => [id, name] as const);
  return (
    <AppShell user={user}>
      <BusinessScreen>
        <ContentCalendar
          data={data}
          period={period}
          status={status ?? ''}
          client={
            client && {
              id: client.id,
              name: client.name,
              locale: client.locale,
              whatsappDigits: can('clients', 'view')
                ? (detail!.contacts.find(({ isPrimary }) => isPrimary)?.whatsappDigits ?? null)
                : null,
            }
          }
          clientNames={Object.fromEntries(client ? [[client.id, client.name], ...options] : options)}
          today={today}
          webUrl={getPublicWebUrl()}
          access={{
            create: can('content-calendar', 'create'),
            edit: can('content-calendar', 'edit'),
            publish: can('content-calendar', 'publish'),
            delete: can('content-calendar', 'delete'),
          }}
        />
      </BusinessScreen>
    </AppShell>
  );
});
