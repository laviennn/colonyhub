'use client';

import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '../proposals/ConfirmDialog';
import { EmptyState, LimitNote, SidePanel, useNotice } from '../shared';

type Item = { id: string; revision: number };

/** What the rows and the form of a list get. */
export type ItemActions<T> = {
  edit: (item: T) => void;
  /** Asks first. */
  remove: (item: T) => void;
};

/**
 * One list of a project with what all of them share: the title, the button that adds, the panel with the
 * form, and the question before something is removed.
 */
export function ItemSection<T extends Item>({
  id,
  title,
  /** In a sentence, such as "tautan". */
  noun,
  items,
  limitReached,
  empty,
  canAdd,
  intro,
  removeUrl,
  nameOf,
  form,
  children,
}: {
  id: string;
  title: string;
  noun: string;
  items: T[];
  limitReached: boolean;
  empty: ReactNode;
  canAdd: boolean;
  intro?: ReactNode;
  removeUrl?: (item: T) => string;
  nameOf: (item: T) => string;
  /** Without `item` it adds one. */
  form: (props: { item: T | undefined; onSaved: () => void; onCancel: () => void }) => ReactNode;
  children: (item: T, actions: ItemActions<T>) => ReactNode;
}) {
  const [editing, setEditing] = useState<T | 'new' | null>(null);
  const [removing, setRemoving] = useState<T | null>(null);
  const notify = useNotice();
  const isNew = editing === 'new';
  const actions = { edit: setEditing, remove: setRemoving };
  const close = () => setEditing(null);
  const named = noun.charAt(0).toUpperCase() + noun.slice(1);
  return (
    <section className="cc-card cc-stack" aria-labelledby={id}>
      <div className="cc-section-head">
        <h2 id={id} className="cc-card-title">
          {title}
        </h2>
        {canAdd ? (
          <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setEditing('new')}>
            + Add {noun}
          </button>
        ) : null}
      </div>
      {intro}
      {items.length === 0 ? (
        <EmptyState>{empty}</EmptyState>
      ) : (
        <ul className="cc-list">
          {items.map((item) => (
            <li key={item.id} className="cc-list-row cc-client-row">
              {children(item, actions)}
            </li>
          ))}
        </ul>
      )}
      <LimitNote reached={limitReached} count={items.length} />
      <SidePanel open={editing !== null} onClose={close} title={`${isNew ? 'Add' : 'Edit'} ${noun}`}>
        {editing
          ? form({
              item: editing === 'new' ? undefined : editing,
              onCancel: close,
              onSaved: () => {
                close();
                notify(`${named} saved.`);
              },
            })
          : null}
      </SidePanel>
      {removeUrl ? (
        <ConfirmDialog
          open={removing !== null}
          title={`Delete ${noun}`}
          submitLabel={`Delete ${noun}`}
          isDanger
          mutation={
            removing
              ? { method: 'POST', url: removeUrl(removing), body: { expectedRevision: removing.revision } }
              : undefined
          }
          onClose={() => setRemoving(null)}
          onDone={() => {
            setRemoving(null);
            notify(`${named} deleted.`);
          }}
        >
          <p className="cc-anywhere">
            <strong>{removing ? nameOf(removing) : ''}</strong> will be deleted for good.
          </p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
