import { mergeLatest, type Difference, type FormValue, type FormValues } from './merge-latest';
import { readBusiness, refusal, SAVED_ONLY, type Answer, type Mutation, type Refusal } from './requests';
import { createStore } from './store';

export type Stored<V extends FormValues> = { values: V; revision: number };

export type RecordFormState<V extends FormValues> = {
  values: V;
  /** The stored values the form started from, or the latest ones after a conflict. */
  stored: V;
  /** Undefined for a record that does not exist yet. */
  revision: number | undefined;
  refusal: Refusal | null;
  conflict: { differences: Difference[] } | null;
  /** How often saving failed, so the form knows when to move the focus. */
  failures: number;
  /** From the click until everything after the save is done as well. */
  busy: boolean;
};

export type SubmitOptions<V extends FormValues, T> = {
  /** Null when it did not send, because another change is still on its way. */
  send: (mutation: Mutation) => Promise<Answer<T> | null>;
  url: string;
  /** Runs before anything is sent. What it refuses is shown in the form, and nothing is sent. */
  prepare?: (values: V) => Promise<Refusal | null>;
  toBody: (values: V) => unknown;
  /** What a change says next to its `patch`, such as a confirmation. */
  extra?: Record<string, unknown>;
  /** For what is neither making nor changing a record, such as issuing it. It takes the place of `url` and `toBody`. */
  mutation?: (values: V) => Mutation;
  /** Where to read the record again, and how to find it in the answer. Null when it is gone. */
  latest?: { url: string; read: (value: never) => Stored<V> | null };
  /** Gets what was sent too, because the fields may have changed since. The form waits for it. */
  onSaved: (value: T, sent: V) => void | Promise<void>;
};

/** The part of `useRecordForm` that is not React. */
export function createRecordForm<V extends FormValues>({
  values,
  draft,
  revision,
}: {
  values: V;
  draft?: Partial<V>;
  revision?: number;
}) {
  const store = createStore<RecordFormState<V>>({
    values: { ...values, ...draft },
    stored: values,
    revision,
    refusal: null,
    conflict: null,
    failures: 0,
    busy: false,
  });
  const { getState, update } = store;
  const fail = (reason: Refusal) => update({ refusal: reason, failures: getState().failures + 1 });

  const save = async <T>({ send, url, prepare, toBody, extra, mutation, latest, onSaved }: SubmitOptions<V, T>) => {
    const { values: sent, revision: expectedRevision } = getState();
    const obstacle = await prepare?.(sent);
    if (obstacle) return fail(obstacle);
    const answer = await send(
      mutation
        ? mutation(sent)
        : expectedRevision === undefined
          ? { method: 'POST', url, body: { input: toBody(sent) } }
          : { method: 'PATCH', url, body: { ...extra, expectedRevision, patch: toBody(sent) } },
    );
    if (!answer) return;
    if (answer.ok) {
      update({ refusal: null, conflict: null });
      try {
        await onSaved(answer.value, sent);
      } catch {
        fail(refusal(SAVED_ONLY, 'Data sudah tersimpan, tetapi halaman ini gagal melanjutkan. Muat ulang halaman.'));
      }
      return;
    }
    if (answer.status !== 409 || !latest) return fail(answer);

    const reading = await readBusiness<never>(latest.url);
    if (!reading.ok) return fail(reading);
    const newest = latest.read(reading.value);
    if (!newest) return fail(answer);
    // The values of this moment: the user could go on typing in the meantime.
    const { stored, values: typed, failures } = getState();
    const merged = mergeLatest(stored, typed, newest.values);
    update({
      refusal: null,
      conflict: { differences: merged.differences },
      stored: newest.values,
      revision: newest.revision,
      values: merged.values,
      failures: failures + 1,
    });
  };

  return {
    getState,
    subscribe: store.subscribe,
    set: (name: keyof V & string, value: FormValue) => {
      const { values: before, refusal: shown } = getState();
      // Issues inside a list go too: `rows.1.number` may be another row now.
      const issues = Object.entries(shown?.issues ?? {}).filter(
        ([field]) => field !== name && !field.startsWith(`${name}.`),
      );
      update({
        values: { ...before, [name]: value },
        ...(shown ? { refusal: { ...shown, issues: Object.fromEntries(issues) } } : {}),
      });
    },
    /** Drops what was typed and shows the latest stored values. */
    takeLatest: () => update({ values: getState().stored, conflict: null, refusal: null }),
    /**
     * For a form that stays open after a save. It goes on with what the server stored of `sent`, and
     * keeps what the user typed since then.
     */
    accept: (latest: V, revision: number, sent: V) =>
      update({ values: mergeLatest(sent, getState().values, latest).values, stored: latest, revision }),
    submit: async <T>(options: SubmitOptions<V, T>) => {
      const { busy, refusal: shown } = getState();
      if (busy) return;
      // It is stored, and its operation has ended, so sending it again would store it a second time.
      if (shown?.code === SAVED_ONLY) return fail(shown);
      update({ busy: true });
      try {
        await save(options);
      } finally {
        update({ busy: false });
      }
    },
  };
}
