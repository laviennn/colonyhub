'use client';

import { useState, useSyncExternalStore } from 'react';
import type { FormValue, FormValues } from './merge-latest';
import { createRecordForm, type RecordFormState, type SubmitOptions } from './record-form';
import { useMutation } from './use-mutation';
import { usePanel } from './SidePanel';

export type { Stored } from './record-form';

/** What a form calls its fields. `show` turns a stored value into text for the conflict notice. */
export type FieldInfo = {
  label: string;
  show?: (value: string) => string;
  /** For a list with too many rows to show all of them. */
  isLong?: boolean;
};
export type Fields<V extends FormValues> = { [K in keyof V]: FieldInfo };

export type RecordForm<V extends FormValues> = RecordFormState<V> & {
  fields: Fields<V>;
  issues: Record<string, string>;
  set: (name: keyof V & string, value: FormValue) => void;
  /** Drops what was typed and shows the latest stored values. */
  takeLatest: () => void;
  /** For a form that stays open after a save: `sent` is what `onSaved` got. */
  accept: (latest: V, revision: number, sent: V) => void;
  submit: () => Promise<void>;
};

/**
 * A form for one record. With `revision` it changes the record (`PATCH`, `{ patch }`), without one it
 * makes a new one (`POST`, `{ input }`). When someone else changed the record in the meantime, it reads
 * `latest`, keeps what the user typed, and lets them save again on top of the new revision.
 *
 * `onSaved` may take its time: the form stays busy, and its panel open, until it is done.
 */
export function useRecordForm<V extends FormValues, T>({
  fields,
  values,
  draft,
  revision,
  ...options
}: {
  fields: Fields<V>;
  /** The stored values, or the defaults of a new record. */
  values: V;
  /** Changes the form suggests, treated as if the user made them. */
  draft?: Partial<V>;
  revision?: number;
} & Omit<SubmitOptions<V, T>, 'send'>): RecordForm<V> {
  const { send } = useMutation();
  const panel = usePanel();
  const [form] = useState(() => createRecordForm({ values, draft, revision }));
  const state = useSyncExternalStore(form.subscribe, form.getState, form.getState);
  return {
    ...state,
    fields,
    issues: state.refusal?.issues ?? {},
    set: form.set,
    takeLatest: form.takeLatest,
    accept: form.accept,
    submit: async () => {
      const release = panel?.hold();
      try {
        await form.submit<T>({ ...options, send });
      } finally {
        release?.();
      }
    },
  };
}
