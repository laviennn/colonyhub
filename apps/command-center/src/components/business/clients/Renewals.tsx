'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatRupiah } from '@colonyhub/content/business';
import { dueState, EmptyState, formatDate, mayMoveFocus, SidePanel, useNotice, type ListData } from '../shared';
import { ClientTabs } from './ClientsHead';
import { RENEWAL_KIND_LABELS } from './labels';
import { groupRenewals } from './renewal-groups';
import { ExtendForm, RenewalForm, type ClientOption } from './RenewalForms';
import type { ClientAccess, RenewalItem, SavedRenewal } from './types';

type Opened = { panel: 'add' } | { panel: 'edit' | 'extend'; renewal: RenewalItem };

/** The tab with everything that ends some day, of all clients and of colonyhub itself. */
export function RenewalList({
  initial: { items, limitReached },
  clientOptions,
  today,
  access,
}: {
  initial: ListData<RenewalItem>;
  clientOptions: ClientOption[];
  today: string;
  access: ClientAccess;
}) {
  return (
    <RenewalPanels items={items} clientOptions={clientOptions}>
      {(open) => (
        <>
          <div className="cc-toolbar">
            <ClientTabs current="perpanjangan" />
            {access.create ? <AddButton onClick={() => open({ panel: 'add' })} /> : null}
          </div>
          {items.length === 0 ? (
            <EmptyState>
              Belum ada perpanjangan. Catat domain, hosting, lisensi, dan kontrak di sini supaya tidak ada yang lewat
              tanggal.
            </EmptyState>
          ) : (
            groupRenewals(items, today).map(({ title, items: group }) => (
              <section key={title} className="cc-stack" aria-label={title}>
                <h2 className="cc-card-title">
                  {title} ({group.length})
                </h2>
                <RenewalRows items={group} today={today} access={access} onOpen={open} showOwner />
              </section>
            ))
          )}
          {limitReached ? <p className="cc-ss-muted">Hanya {items.length} perpanjangan pertama yang dimuat.</p> : null}
        </>
      )}
    </RenewalPanels>
  );
}

/** The renewals of one client, on its own page. */
export function RenewalSection({
  clientId,
  items,
  today,
  access,
}: {
  clientId: string;
  items: RenewalItem[];
  today: string;
  access: ClientAccess;
}) {
  return (
    <RenewalPanels items={items} clientId={clientId} clientOptions={[]}>
      {(open) => (
        <section className="cc-card cc-stack" aria-labelledby="client-renewals">
          <div className="cc-section-head">
            <h2 id="client-renewals" className="cc-card-title">
              Perpanjangan
            </h2>
            {access.create ? <AddButton onClick={() => open({ panel: 'add' })} /> : null}
          </div>
          {items.length === 0 ? (
            <EmptyState>Belum ada domain, hosting, atau kontrak yang dicatat.</EmptyState>
          ) : (
            <RenewalRows items={items} today={today} access={access} onOpen={open} />
          )}
        </section>
      )}
    </RenewalPanels>
  );
}

function AddButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="cc-btn cc-btn--ghost" data-add-renewal onClick={onClick}>
      + Tambah perpanjangan
    </button>
  );
}

/** The forms around a list of renewals. After a save the focus goes to the renewal, wherever it is now. */
function RenewalPanels({
  items,
  clientId,
  clientOptions,
  children,
}: {
  items: RenewalItem[];
  clientId?: string;
  clientOptions: ClientOption[];
  children: (open: (opened: Opened) => void) => ReactNode;
}) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const notify = useNotice();
  const list = useRef<HTMLDivElement>(null);
  const saved = useRef<{ id: string; revision: number } | null>(null);
  useEffect(() => {
    const target = saved.current;
    if (!target || !items.some(({ id, revision }) => id === target.id && revision >= target.revision)) return;
    saved.current = null;
    if (!mayMoveFocus(`[data-renewal="${target.id}"], [data-add-renewal]`)) return;
    list.current?.querySelector<HTMLElement>(`[data-renewal="${target.id}"]`)?.focus();
  }, [items]);

  const close = () => setOpened(null);
  const finish = (notice: string) => (renewal: SavedRenewal) => {
    saved.current = { id: renewal.id, revision: renewal.revision };
    close();
    notify(notice);
  };
  const renewal = opened && opened.panel !== 'add' ? opened.renewal : undefined;
  return (
    <div ref={list} className="cc-renewals">
      {children(setOpened)}
      <SidePanel
        open={opened?.panel === 'add' || opened?.panel === 'edit'}
        onClose={close}
        title={renewal ? 'Ubah perpanjangan' : 'Tambah perpanjangan'}
      >
        {opened ? (
          <RenewalForm
            key={renewal?.id}
            renewal={renewal}
            clientId={clientId}
            clientOptions={clientOptions}
            onCancel={close}
            onSaved={finish('Perpanjangan tersimpan.')}
          />
        ) : null}
      </SidePanel>
      <SidePanel open={opened?.panel === 'extend'} onClose={close} title="Sudah diperpanjang" variant="dialog">
        {renewal ? (
          <ExtendForm
            key={renewal.id}
            renewal={renewal}
            onCancel={close}
            onSaved={(extended) =>
              finish(`${extended.name} sekarang berlaku sampai ${formatDate(extended.expiresOn)}.`)(extended)
            }
          />
        ) : null}
      </SidePanel>
    </div>
  );
}

function RenewalRows({
  items,
  today,
  access,
  onOpen,
  showOwner = false,
}: {
  items: RenewalItem[];
  today: string;
  access: ClientAccess;
  onOpen: (opened: Opened) => void;
  showOwner?: boolean;
}) {
  return (
    <ul className="cc-list">
      {items.map((renewal) => (
        <li key={renewal.id} className="cc-list-row cc-client-row" data-renewal={renewal.id} tabIndex={-1}>
          <div className="cc-list-main">
            <p className="cc-list-title">{renewal.name}</p>
            <p className="cc-anywhere">
              {RENEWAL_KIND_LABELS[renewal.kind]}
              {renewal.vendor ? `, ${renewal.vendor}` : ''}
              {showOwner ? <Owner renewal={renewal} /> : null}
            </p>
            <p className="cc-list-meta">
              <Expiry renewal={renewal} today={today} />
              <span>
                {renewal.cost === null ? 'Dibayar' : `${formatRupiah(renewal.cost)}, dibayar`}{' '}
                {renewal.payer}
              </span>
              {renewal.autoRenew ? <span>Diperpanjang otomatis</span> : null}
            </p>
          </div>
          {access.edit ? (
            <div className="cc-actions">
              {renewal.status === 'aktif' ? (
                <button
                  type="button"
                  className="cc-btn cc-btn--ghost"
                  onClick={() => onOpen({ panel: 'extend', renewal })}
                >
                  Sudah diperpanjang<span className="cc-sr"> {renewal.name}</span>
                </button>
              ) : null}
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => onOpen({ panel: 'edit', renewal })}>
                Ubah<span className="cc-sr"> {renewal.name}</span>
              </button>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Owner({ renewal }: { renewal: RenewalItem }) {
  if (renewal.clientId === null) return <span className="cc-badge cc-own">colonyhub</span>;
  return (
    <>
      {' untuk '}
      <Link href={`/clients/${renewal.clientId}`} className="cc-text-link">
        {renewal.clientName}
      </Link>
    </>
  );
}

function Expiry({ renewal, today }: { renewal: RenewalItem; today: string }) {
  if (renewal.status === 'dihentikan') return <span>Dihentikan, berlaku sampai {formatDate(renewal.expiresOn)}</span>;
  const { state, text } = dueState(renewal.expiresOn, today);
  return (
    <span className={`cc-due cc-due--${state}`}>
      {state === 'late' ? `${text}, berakhir ${formatDate(renewal.expiresOn)}` : `Berakhir ${text}`}
    </span>
  );
}
