'use client';

import { useState } from 'react';
import { mergeLatest, type Difference, type FormValue, type FormValues } from './merge-latest';
import { readBusiness, type Refusal } from './requests';
import { useMutation } from './use-mutation';

/** What a form calls its fields. `show` turns a stored value into text for the conflict notice. */
export type FieldInfo = { label: string; show?: (value: string) => string };
export type Fields<V extends FormValues> = { [K in keyof V]: FieldInfo };

export type Stored<V extends FormValues> = { values: V; revision: number };

export type RecordForm<V extends FormValues> = {
  values: V;
  /** The stored values the form started from, or the latest ones after a conflict. */
  stored: V;
  fields: Fields<V>;
  issues: Record<string, string>;
  refusal: Refusal | null;
  conflict: { differences: Difference[] } | null;
  /** How often saving failed, so the form knows when to move the focus. */
  failures: number;
  busy: boolean;
  set: (name: keyof V & string, value: FormValue) => void;
  /** Drops what was typed and shows the latest stored values. */
  takeLatest: () => void;
  submit: () => Promise<void>;
};

/**
 * A form for one record. With `revision` it changes the record (`PATCH`, `{ patch }`), without one it
 * makes a new one (`POST`, `{ input }`). When someone else changed the record in the meantime, it reads
 * `latest`, keeps what the user typed, and lets them save again on top of the new revision.
 */
export function useRecordForm<V extends FormValues, T>({
  fields,
  values: initial,
  draft,
  revision: initialRevision,
  url,
  toBody,
  latest,
  onSaved,
}: {
  fields: Fields<V>;
  /** The stored values, or the defaults of a new record. */
  values: V;
  /** Changes the form suggests, treated as if the user made them. */
  draft?: Partial<V>;
  revision?: number;
  url: string;
  toBody: (values: V) => unknown;
  /** Where to read the record again, and how to find it in the answer. Null when it is gone. */
  latest?: { url: string; read: (value: never) => Stored<V> | null };
  onSaved: (value: T) => void;
}): RecordForm<V> {
  const { busy: isSending, send } = useMutation();
  const [isReading, setIsReading] = useState(false);
  const [stored, setStored] = useState(initial);
  const [revision, setRevision] = useState(initialRevision);
  const [values, setValues] = useState<V>({ ...initial, ...draft });
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState<{ differences: Difference[] } | null>(null);
  const [failures, setFailures] = useState(0);

  const submit = async () => {
    const answer = await send<T>(
      revision === undefined
        ? { method: 'POST', url, body: { input: toBody(values) } }
        : { method: 'PATCH', url, body: { expectedRevision: revision, patch: toBody(values) } },
    );
    if (!answer) return;
    if (answer.ok) {
      setRefusal(null);
      setConflict(null);
      return onSaved(answer.value);
    }
    if (answer.status !== 409 || !latest) {
      setRefusal(answer);
      return setFailures((count) => count + 1);
    }

    setIsReading(true);
    const reading = await readBusiness<never>(latest.url);
    setIsReading(false);
    setFailures((count) => count + 1);
    const newest = reading.ok ? latest.read(reading.value) : null;
    if (!newest) return setRefusal(reading.ok ? answer : reading);
    const merged = mergeLatest(stored, values, newest.values);
    setRefusal(null);
    setConflict({ differences: merged.differences });
    setStored(newest.values);
    setRevision(newest.revision);
    setValues(merged.values);
  };

  return {
    values,
    stored,
    fields,
    issues: refusal?.issues ?? {},
    refusal,
    conflict,
    failures,
    busy: isSending || isReading,
    set: (name, value) => {
      setValues((previous) => ({ ...previous, [name]: value }));
      setRefusal((previous) => {
        if (!previous?.issues[name]) return previous;
        const issues = Object.fromEntries(Object.entries(previous.issues).filter(([field]) => field !== name));
        return { ...previous, issues };
      });
    },
    takeLatest: () => {
      setValues(stored);
      setConflict(null);
      setRefusal(null);
    },
    submit,
  };
}
