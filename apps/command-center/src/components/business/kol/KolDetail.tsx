'use client';

import Link from 'next/link';
import { useState } from 'react';
import { formatWhatsappDisplay } from '@colonyhub/content/business';
import { ContactLinks } from '../clients/parts';
import { ConfirmDialog } from '../proposals/ConfirmDialog';
import {
  EmptyState,
  ErasePanel,
  Fact,
  formatDate,
  LimitNote,
  RefusalAlert,
  SidePanel,
  useMutation,
  useNotice,
  type Refusal,
} from '../shared';
import { KolForm } from './KolForm';
import { KOL_STATUS_LABELS } from './labels';
import { accountName, feeText, followersText, PlacementBadge, rateText } from './parts';
import type { KolAccess, KolView } from './types';

export function KolDetail({
  detail: { kol, placements },
  isAnonymized,
  today,
  access,
}: {
  detail: KolView;
  isAnonymized: boolean;
  today: string;
  access: KolAccess;
}) {
  const notify = useNotice();
  const { busy, send } = useMutation();
  const [opened, setOpened] = useState<'edit' | 'archive' | 'remove' | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const close = () => setOpened(null);
  const finish = (notice: string) => {
    close();
    notify(notice);
  };
  const isArchived = kol.status === 'arsip';

  const reactivate = async () => {
    const { name, platforms, niches } = kol;
    const answer = await send({
      method: 'PATCH',
      url: `/api/business/kols/${kol.id}`,
      body: { expectedRevision: kol.revision, patch: { name, platforms, niches, status: 'aktif' } },
    });
    setRefusal(answer && !answer.ok ? answer : null);
    if (answer?.ok) notify('Kreator ini aktif lagi.');
  };

  return (
    <>
      <div className="cc-page-head cc-client-head">
        <div>
          <Link href="/kol" className="cc-text-link">
            Semua kreator
          </Link>
          <h1 className="cc-anywhere">{kol.name}</h1>
          <p className="cc-list-meta">
            <span className={`cc-badge ${isArchived ? 'cc-badge--archived' : 'cc-badge--published'}`}>{KOL_STATUS_LABELS[kol.status]}</span>
          </p>
        </div>
        <ContactLinks contact={kol} name={kol.name} />
      </div>
      {isAnonymized ? (
        <p className="cc-alert">Data pribadi kreator ini sudah dihapus. Hasil dan honornya tetap ada untuk laporan.</p>
      ) : null}
      {refusal ? <RefusalAlert refusal={refusal} /> : null}

      <section className="cc-card cc-stack" aria-labelledby="kol-summary">
        <div className="cc-section-head">
          <h2 id="kol-summary" className="cc-card-title">
            Ringkasan
          </h2>
          {isAnonymized ? null : (
            <div className="cc-actions">
              {access.edit ? (
                <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setOpened('edit')}>
                  Ubah kreator
                </button>
              ) : null}
              {isArchived && access.edit ? (
                <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={busy} onClick={reactivate}>
                  Aktifkan lagi
                </button>
              ) : null}
              {!isArchived && access.delete ? (
                <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setOpened('archive')}>
                  Arsipkan
                </button>
              ) : null}
            </div>
          )}
        </div>
        <dl className="cc-facts cc-facts--wide">
          <Fact term="Akun">
            {kol.platforms.length > 0 ? (
              <ul>
                {kol.platforms.map((account) => (
                  <li key={`${account.platform} ${account.handle}`}>
                    <strong>{accountName(account)}</strong>
                    <br />
                    {followersText(account)}
                  </li>
                ))}
              </ul>
            ) : null}
          </Fact>
          {access.money ? (
            <Fact term="Tarif">
              {kol.rates && kol.rates.length > 0 ? (
                <ul>
                  {kol.rates.map((rate, index) => (
                    <li key={index}>
                      <strong>{rate.label}</strong>
                      <br />
                      {rateText(rate)}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Fact>
          ) : null}
          <Fact term="Niche">{kol.niches.join(', ')}</Fact>
          <Fact term="Kota">{kol.city}</Fact>
          <Fact term="WhatsApp">{kol.whatsappDigits ? formatWhatsappDisplay(kol.whatsappDigits) : null}</Fact>
          <Fact term="Email">{kol.email}</Fact>
          <Fact term="Catatan">{kol.notes}</Fact>
        </dl>
      </section>

      <section className="cc-card cc-stack" aria-labelledby="kol-work">
        <h2 id="kol-work" className="cc-card-title">
          Kerja sama
        </h2>
        {placements.items.length === 0 ? (
          <EmptyState>Belum ada kerja sama. Tambahkan dari halaman kampanye.</EmptyState>
        ) : (
          <ul className="cc-list">
            {placements.items.map((placement) => (
              <li key={placement.id} className="cc-list-row cc-client-row">
                <div className="cc-list-main">
                  <Link href={`/kol/kampanye/${placement.campaignId}`} className="cc-list-title cc-row-link">
                    {placement.campaignName}
                  </Link>
                  <p className="cc-client-contact">{placement.deliverable}</p>
                  <p className="cc-list-meta">
                    <PlacementBadge status={placement.status} />
                    <span>{placement.clientName}</span>
                    {access.money ? <span>{feeText(placement.agreedFee)}</span> : null}
                    {placement.dueOn ? <span>Tayang paling lambat {formatDate(placement.dueOn)}</span> : null}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <LimitNote reached={placements.limitReached} count={placements.items.length} />
      </section>

      {access.delete && !isAnonymized ? (
        <section className="cc-card cc-stack" aria-labelledby="kol-remove">
          <h2 id="kol-remove" className="cc-card-title">
            Hapus data pribadi
          </h2>
          <p className="cc-ss-muted">Untuk kreator yang memintanya. Tidak bisa dibatalkan.</p>
          <div className="cc-actions">
            <button type="button" className="cc-btn cc-btn--danger" onClick={() => setOpened('remove')}>
              Hapus data pribadi
            </button>
          </div>
        </section>
      ) : null}

      <SidePanel open={opened === 'edit'} onClose={close} title="Ubah kreator">
        <KolForm kol={kol} today={today} canSeeMoney={access.money} onCancel={close} onSaved={() => finish('Data kreator tersimpan.')} />
      </SidePanel>
      <ConfirmDialog
        open={opened === 'archive'}
        title="Arsipkan kreator"
        submitLabel="Arsipkan"
        mutation={{ method: 'POST', url: `/api/business/kols/${kol.id}/archive`, body: { expectedRevision: kol.revision } }}
        onClose={close}
        onDone={() => finish('Kreator diarsipkan.')}
      >
        <p>Kreator ini tidak bisa dipilih untuk kerja sama baru. Riwayatnya tetap ada, dan Anda bisa mengaktifkannya lagi.</p>
      </ConfirmDialog>
      <ErasePanel
        open={opened === 'remove'}
        name={kol.name}
        url={`/api/business/kols/${kol.id}/anonymize`}
        removed={['nama, akun, dan jumlah pengikut', 'nomor WhatsApp, email, dan kota', 'catatan dan tautan kontennya']}
        kept="Niche, tarif, hasil, dan honor yang sudah dibayar tetap tersimpan tanpa nama, untuk laporan."
        onClose={close}
        onDone={() => finish('Data pribadi sudah dihapus.')}
      />
    </>
  );
}
