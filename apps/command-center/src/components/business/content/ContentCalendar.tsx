'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore, useTransition } from 'react';
import { contentCalendar, shiftPeriod, type Period } from '@colonyhub/content/business';
import { ChevronIcon } from '@/components/icons';
import { FilterSelect, formatPeriod, LimitNote, SidePanel, useNotice, type ListData } from '../shared';
import { ContentAgenda, ContentRows } from './ContentAgenda';
import { ContentItemForm } from './ContentItemForm';
import { ContentItemPanel } from './ContentItemPanel';
import { ContentMonth } from './ContentMonth';
import { CONTENT_STATUS_LABELS } from './labels';
import { RequestReview } from './RequestReview';
import type { CalendarClient, ContentAccess, ContentItem } from './types';

type View = 'bulan' | 'daftar';
const VIEWS: Record<View, string> = { bulan: 'Bulan', daftar: 'Daftar' };

const NARROW = '(max-width: 768px)';
function watchWidth(onChange: () => void) {
  const query = window.matchMedia(NARROW);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
const isNarrowNow = () => window.matchMedia(NARROW).matches;
const isNarrowOnServer = () => false;

/** The month is in the address, so every step in it comes from the server and can be shared. */
export function ContentCalendar({
  data: { items, limitReached },
  period,
  status,
  client,
  clientNames,
  today,
  webUrl,
  access,
}: {
  data: ListData<ContentItem>;
  period: Period;
  status: string;
  /** Null for the calendar of everybody. */
  client: CalendarClient | null;
  clientNames: Record<string, string>;
  today: string;
  webUrl: string;
  access: ContentAccess;
}) {
  const router = useRouter();
  const notify = useNotice();
  const [isLoading, startLoading] = useTransition();
  // Until someone chooses, a wide screen shows the month and a phone the list: see business.css.
  const [view, setView] = useState<View | null>(null);
  const isNarrow = useSyncExternalStore(watchWidth, isNarrowNow, isNarrowOnServer);
  const current = view ?? (isNarrow ? 'daftar' : 'bulan');
  const [isAdding, setIsAdding] = useState(false);
  const [opened, setOpened] = useState<ContentItem | null>(null);
  const { weeks, unplanned } = contentCalendar(period, items);
  const latest = opened && (items.find(({ id }) => id === opened.id) ?? opened);

  const addressOf = (change: { bulan?: string; klien?: string; status?: string }) => {
    const query = { bulan: period, klien: client?.id ?? '', status, ...change };
    return `/content-calendar?${new URLSearchParams(Object.entries(query).filter(([, value]) => value))}`;
  };
  const go = (change: Parameters<typeof addressOf>[0]) => startLoading(() => router.push(addressOf(change)));
  const finish = (notice: string) => {
    setOpened(null);
    setIsAdding(false);
    notify(notice);
  };
  const rows = { showClient: client === null, onOpen: setOpened };

  return (
    <>
      <div className="cc-page-head">
        <h1>Kalender Konten</h1>
        {access.create ? (
          <button type="button" className="cc-btn cc-btn--lime" onClick={() => setIsAdding(true)}>
            + Konten
          </button>
        ) : null}
      </div>
      <div className="cc-toolbar">
        <nav className="cc-month-nav" aria-label="Pilih bulan">
          <Link href={addressOf({ bulan: shiftPeriod(period, -1) })} className="cc-btn cc-btn--ghost">
            <ChevronIcon direction="left" />
            <span className="cc-sr">Bulan sebelumnya</span>
          </Link>
          <h2 aria-live="polite">{formatPeriod(period)}</h2>
          <Link href={addressOf({ bulan: shiftPeriod(period, 1) })} className="cc-btn cc-btn--ghost">
            <ChevronIcon direction="right" />
            <span className="cc-sr">Bulan berikutnya</span>
          </Link>
        </nav>
        <div className="cc-toolbar-filters">
          <FilterSelect
            label="Klien"
            all="Semua klien"
            options={clientNames}
            value={client?.id ?? ''}
            onChange={(klien) => go({ klien })}
          />
          <FilterSelect
            label="Status konten"
            all="Semua status"
            options={CONTENT_STATUS_LABELS}
            value={status}
            onChange={(next) => go({ status: next })}
          />
          <div role="group" aria-label="Tampilan" className="cc-filters cc-views">
            {(Object.keys(VIEWS) as View[]).map((name) => (
              <button key={name} type="button" className="cc-pill" aria-pressed={current === name} onClick={() => setView(name)}>
                {VIEWS[name]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div aria-busy={isLoading} className="cc-stack">
        {view === 'daftar' ? null : (
          <div className={view ? undefined : 'cc-only-wide'}>
            <ContentMonth weeks={weeks} period={period} today={today} {...rows} />
          </div>
        )}
        {view === 'bulan' ? null : (
          <div className={view ? undefined : 'cc-only-narrow'}>
            <ContentAgenda weeks={weeks} today={today} {...rows} />
          </div>
        )}
        <LimitNote reached={limitReached} count={items.length} />
      </div>

      {unplanned.length > 0 ? (
        <section className="cc-stack cc-stack--tight" aria-labelledby="content-unplanned">
          <h2 id="content-unplanned" className="cc-section-title">
            Belum dijadwalkan
          </h2>
          <ContentRows items={unplanned} {...rows} />
        </section>
      ) : null}

      {access.publish ? (
        client ? (
          <RequestReview client={client} items={items} today={today} webUrl={webUrl} />
        ) : (
          <p className="cc-ss-muted">Pilih satu klien untuk mengirim kontennya sebulan sekaligus untuk disetujui.</p>
        )
      ) : null}

      <SidePanel open={isAdding} onClose={() => setIsAdding(false)} title="Tambah konten">
        <ContentItemForm client={client} onCancel={() => setIsAdding(false)} onSaved={() => finish('Konten tersimpan.')} />
      </SidePanel>
      <SidePanel open={opened !== null} onClose={() => setOpened(null)} title="Konten">
        {latest ? <ContentItemPanel key={latest.id} item={latest} access={access} onDone={finish} /> : null}
      </SidePanel>
    </>
  );
}
