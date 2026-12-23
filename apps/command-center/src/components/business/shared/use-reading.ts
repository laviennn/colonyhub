'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { createReading, listAnswer, questionOf, type ListData, type ReadingState } from './reading';
import type { Refusal } from './requests';

export type Reading<T> = {
  /** Can be there next to `error`: then it is what was read before. Never drop an open form for an error. */
  data: T | null;
  /** True while newer data is on its way; `data` is the older one until then. */
  loading: boolean;
  error: Refusal | null;
  reload: () => void;
};

const TYPING_MS = 300;

/**
 * Reads from a business API whenever `url` or `filters` change; null reads nothing. `stamp` is any value
 * that changes when the same address has to be read again.
 */
export function useReading<T>(
  url: string | null,
  filters: Record<string, string> = {},
  stamp?: unknown,
): Reading<T> & Pick<ReadingState<T>, 'filters'> {
  const [reading] = useState(() => createReading<T>());
  const state = useSyncExternalStore(reading.subscribe, reading.getState, reading.getState);
  const query = JSON.stringify(filters);

  useEffect(() => {
    if (url === null) return;
    // Someone may still be typing; a choice from a list may wait this long as well.
    reading.load(url, JSON.parse(query), query === '{}' ? 0 : TYPING_MS);
    return reading.cancel;
  }, [reading, url, query, stamp]);

  // The effect asks after the first render with a new question, and this is not to miss that moment.
  const isAsked = url !== null && state.asked === questionOf(url, filters);
  return {
    data: state.url === url ? state.data : null,
    filters: state.filters,
    loading: url !== null && (state.loading || !isAsked),
    error: isAsked ? state.error : null,
    reload: () => {
      if (url !== null) reading.load(url, filters);
    },
  };
}

/**
 * A list with filters. Without a filter it shows `initial`, which came with the page and is renewed after
 * every save; with one it asks the API. `filters` is what the user chose, `shown` what the rows answer:
 * a notice or an action that is only right for one filter must look at `shown`.
 */
export function useFilteredList<T, F extends string>(url: string, initial: ListData<T>, names: readonly F[]) {
  const none = Object.fromEntries(names.map((name) => [name, ''])) as Record<F, string>;
  const [filters, setFilters] = useState(none);
  const isFiltered = names.some((name) => filters[name].trim() !== '');
  const reading = useReading<ListData<T>>(isFiltered ? url : null, filters, initial);
  return {
    filters,
    setFilter: (name: F, value: string) => setFilters((previous) => ({ ...previous, [name]: value })),
    clearFilters: () => setFilters(none),
    isFiltered,
    ...listAnswer(initial, none, isFiltered, reading),
    loading: reading.loading,
    error: reading.error,
    reload: reading.reload,
  };
}
