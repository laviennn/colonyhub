'use client';

import { useState } from 'react';
import { formatRupiah, type RetainerStatus } from '@colonyhub/content/business';
import { ConfirmDialog } from '../proposals/ConfirmDialog';
import { EmptyState, formatDate, formatPeriod, LimitNote, SidePanel, useNotice, useSteps, type ListData } from '../shared';
import { RetainerBadge } from './parts';
import { RetainerForm } from './RetainerForm';
import type { FinanceAccess, RetainerItem } from './types';

const ROWS_PER_STEP = 25;

/** What can be done with one in this state, as the server allows it. */
const MOVES: Record<RetainerStatus, { to: RetainerStatus; label: string }[]> = {
  menunggu: [
    { to: 'aktif', label: 'Aktifkan' },
    { to: 'selesai', label: 'Akhiri' },
  ],
  aktif: [
    { to: 'jeda', label: 'Jeda' },
    { to: 'selesai', label: 'Akhiri' },
  ],
  jeda: [
    { to: 'aktif', label: 'Lanjutkan' },
    { to: 'selesai', label: 'Akhiri' },
  ],
  selesai: [],
};

const MEANING: Partial<Record<RetainerStatus, string>> = {
  aktif: 'Mulai sekarang draft invoice dibuat otomatis setiap bulan. Tidak ada yang terbit tanpa Anda. Bulan selama dijeda tidak ditagih.',
  jeda: 'Tidak ada draft baru sampai retainer ini dilanjutkan. Bulan selama dijeda tidak ditagih.',
  selesai: 'Tidak ada draft baru lagi, dan retainer yang berakhir tidak bisa dibuka lagi. Invoice yang sudah ada tetap ada.',
};
const DONE: Partial<Record<RetainerStatus, string>> = {
  aktif: 'Retainer aktif.',
  jeda: 'Retainer dijeda.',
  selesai: 'Retainer diakhiri.',
};

export function RetainerList({
  list: { items, limitReached },
  access,
}: {
  list: ListData<RetainerItem>;
  access: FinanceAccess;
}) {
  const notify = useNotice();
  const [editing, setEditing] = useState<RetainerItem | 'new' | null>(null);
  const [moving, setMoving] = useState<{ retainer: RetainerItem; to: RetainerStatus; label: string } | null>(null);
  const { visible, more } = useSteps(items, ROWS_PER_STEP);
  // As the list has it now: a colleague may have changed it since the dialog was opened.
  const target = moving && (items.find(({ id }) => id === moving.retainer.id) ?? moving.retainer);
  return (
    <>
      <div className="cc-section-head">
        <p className="cc-ss-muted cc-fin-note">
          Retainer aktif membuat draft invoice setiap bulan. Menutup proyek tidak menghentikan retainernya: jeda atau akhiri
          di sini.
        </p>
        {access.create ? (
          <button type="button" className="cc-btn cc-btn--navy" onClick={() => setEditing('new')}>
            + Tambah retainer
          </button>
        ) : null}
      </div>
      {items.length === 0 ? (
        <EmptyState>Belum ada retainer. Proposal yang disetujui dengan biaya bulanan muncul di sini.</EmptyState>
      ) : (
        <ul className="cc-list">
          {visible.map((item) => (
            <li key={item.id} className="cc-list-row cc-client-row">
              <div className="cc-list-main">
                <p className="cc-list-title">{item.name}</p>
                <p className="cc-client-contact">{[item.clientName, item.projectName].filter(Boolean).join(', ')}</p>
                <p className="cc-list-meta">
                  <RetainerBadge status={item.status} />
                  <span>Ditagih setiap tanggal {item.issueDay}</span>
                  {item.status === 'aktif' && item.nextPeriod ? <span>Berikutnya {formatPeriod(item.nextPeriod)}</span> : null}
                  {item.startsOn && item.status === 'menunggu' ? <span>Mulai {formatDate(item.startsOn)}</span> : null}
                  {item.endsOn ? <span>Berakhir {formatDate(item.endsOn)}</span> : null}
                </p>
              </div>
              <p className="cc-proposal-sum">
                <span>{formatRupiah(item.monthlyTotal)}</span>
                <span>per bulan</span>
              </p>
              <div className="cc-actions">
                {access.publish
                  ? MOVES[item.status].map(({ to, label }) => (
                      <button
                        key={to}
                        type="button"
                        className="cc-btn cc-btn--ghost"
                        onClick={() => setMoving({ retainer: item, to, label })}
                      >
                        {label}
                        <span className="cc-sr"> {item.name}</span>
                      </button>
                    ))
                  : null}
                {access.edit && item.status !== 'selesai' ? (
                  <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setEditing(item)}>
                    Ubah<span className="cc-sr"> {item.name}</span>
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {more}
      <LimitNote reached={limitReached} count={items.length} />
      <SidePanel open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Tambah retainer' : 'Ubah retainer'}>
        {editing ? (
          <RetainerForm
            key={editing === 'new' ? 'new' : editing.id}
            retainer={editing === 'new' ? undefined : editing}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              notify(editing === 'new' ? 'Retainer tersimpan. Aktifkan supaya mulai ditagih.' : 'Retainer tersimpan.');
              setEditing(null);
            }}
          />
        ) : null}
      </SidePanel>
      <ConfirmDialog
        open={moving !== null}
        title={moving ? `${moving.label} retainer` : ''}
        submitLabel={moving?.label ?? ''}
        isDanger={moving?.to === 'selesai'}
        mutation={{
          method: 'POST',
          url: `/api/business/retainers/${target?.id}/status`,
          body: { expectedRevision: target?.revision, status: moving?.to },
        }}
        onClose={() => setMoving(null)}
        onDone={() => {
          notify(DONE[moving!.to]!);
          setMoving(null);
        }}
      >
        <p>
          <strong className="cc-anywhere">{moving?.retainer.name}</strong>
        </p>
        <p>{moving ? MEANING[moving.to] : null}</p>
      </ConfirmDialog>
    </>
  );
}
