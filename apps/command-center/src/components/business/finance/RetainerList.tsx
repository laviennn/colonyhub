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
    { to: 'aktif', label: 'Activate' },
    { to: 'selesai', label: 'End' },
  ],
  aktif: [
    { to: 'jeda', label: 'Pause' },
    { to: 'selesai', label: 'End' },
  ],
  jeda: [
    { to: 'aktif', label: 'Resume' },
    { to: 'selesai', label: 'End' },
  ],
  selesai: [],
};

const MEANING: Partial<Record<RetainerStatus, string>> = {
  aktif: 'From now on a draft invoice is made automatically every month. Nothing is issued without you. Paused months are not billed.',
  jeda: 'No new drafts until this retainer is resumed. Paused months are not billed.',
  selesai: 'No more drafts, and an ended retainer cannot be reopened. Existing invoices stay.',
};
const DONE: Partial<Record<RetainerStatus, string>> = {
  aktif: 'Retainer active.',
  jeda: 'Retainer paused.',
  selesai: 'Retainer ended.',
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
          An active retainer makes a draft invoice every month. Closing a project does not stop its retainer: pause or end it here.
        </p>
        {access.create ? (
          <button type="button" className="cc-btn cc-btn--navy" onClick={() => setEditing('new')}>
            + Add retainer
          </button>
        ) : null}
      </div>
      {items.length === 0 ? (
        <EmptyState>No retainers yet. Approved proposals with a monthly fee show here.</EmptyState>
      ) : (
        <ul className="cc-list">
          {visible.map((item) => (
            <li key={item.id} className="cc-list-row cc-client-row">
              <div className="cc-list-main">
                <p className="cc-list-title">{item.name}</p>
                <p className="cc-client-contact">{[item.clientName, item.projectName].filter(Boolean).join(', ')}</p>
                <p className="cc-list-meta">
                  <RetainerBadge status={item.status} />
                  <span>Billed monthly on day {item.issueDay}</span>
                  {item.status === 'aktif' && item.nextPeriod ? <span>Next {formatPeriod(item.nextPeriod)}</span> : null}
                  {item.startsOn && item.status === 'menunggu' ? <span>Starts {formatDate(item.startsOn)}</span> : null}
                  {item.endsOn ? <span>Ends {formatDate(item.endsOn)}</span> : null}
                </p>
              </div>
              <p className="cc-proposal-sum">
                <span>{formatRupiah(item.monthlyTotal)}</span>
                <span>per month</span>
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
                    Edit<span className="cc-sr"> {item.name}</span>
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {more}
      <LimitNote reached={limitReached} count={items.length} />
      <SidePanel open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add retainer' : 'Edit retainer'}>
        {editing ? (
          <RetainerForm
            key={editing === 'new' ? 'new' : editing.id}
            retainer={editing === 'new' ? undefined : editing}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              notify(editing === 'new' ? 'Retainer saved. Activate it to start billing.' : 'Retainer saved.');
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
