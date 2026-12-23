import { readBusiness, type Refusal } from './requests';
import { createStore } from './store';

type Filters = Record<string, string>;

export type ReadingState<T> = {
  /** What was asked last, as `questionOf` writes it. Null before the first time. */
  asked: string | null;
  loading: boolean;
  error: Refusal | null;
  /** The newest answer. It stays while a newer one is on its way, and when that one fails. */
  data: T | null;
  /** The address and the filters `data` answers, which can be older than what was asked last. */
  url: string | null;
  filters: Filters;
};

export const questionOf = (url: string, filters: Filters) => JSON.stringify([url, filters]);

/** The part of `useReading` that is not React. Only the last question counts. */
export function createReading<T>() {
  const store = createStore<ReadingState<T>>({
    asked: null,
    loading: false,
    error: null,
    data: null,
    url: null,
    filters: {},
  });
  let cancel = () => {};
  return {
    getState: store.getState,
    subscribe: store.subscribe,
    cancel: () => cancel(),
    load: (url: string, filters: Filters, delayMs = 0) => {
      cancel();
      const controller = new AbortController();
      const isOther = store.getState().url !== url;
      store.update({
        asked: questionOf(url, filters),
        loading: true,
        error: null,
        ...(isOther ? { data: null, url, filters: {} } : {}),
      });
      const timer = setTimeout(async () => {
        const answer = await readBusiness<T>(url, { filters, signal: controller.signal });
        if (controller.signal.aborted) return;
        store.update(
          answer.ok ? { data: answer.value, filters, loading: false } : { error: answer, loading: false },
        );
      }, delayMs);
      cancel = () => {
        clearTimeout(timer);
        controller.abort();
      };
    },
  };
}

/** What the list functions of packages/db give. `limitReached`: more records match than `items` holds. */
export type ListData<T> = { items: T[]; limitReached: boolean };

/**
 * The rows to show, with the filters they answer in `shown`. Right after a filter was chosen those are
 * still the rows from before, so anything that depends on a filter has to look at `shown`.
 */
export function listAnswer<T, F extends string>(
  initial: ListData<T>,
  none: Record<F, string>,
  isFiltered: boolean,
  { data, filters }: Pick<ReadingState<ListData<T>>, 'data' | 'filters'>,
): ListData<T> & { shown: Record<F, string> } {
  return isFiltered && data ? { ...data, shown: { ...none, ...filters } } : { ...initial, shown: none };
}
