'use client';

import { useEffect, useState } from 'react';
import { readBusiness, type Refusal } from './requests';

export type Reading<T> = {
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
export function useReading<T>(url: string | null, filters: Record<string, string> = {}, stamp?: unknown): Reading<T> {
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: Refusal | null }>({
    data: null,
    loading: url !== null,
    error: null,
  });
  const [attempt, setAttempt] = useState(0);
  const query = JSON.stringify(filters);

  useEffect(() => {
    if (url === null) return;
    const controller = new AbortController();
    setState((previous) => ({ ...previous, loading: true, error: null }));
    const timer = window.setTimeout(
      async () => {
        const answer = await readBusiness<T>(url, { filters: JSON.parse(query), signal: controller.signal });
        if (controller.signal.aborted) return;
        setState((previous) =>
          answer.ok
            ? { data: answer.value, loading: false, error: null }
            : { data: previous.data, loading: false, error: answer },
        );
      },
      // Someone may still be typing; a choice from a list may wait this long as well.
      query === '{}' ? 0 : TYPING_MS,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [url, query, stamp, attempt]);

  return { ...state, reload: () => setAttempt((count) => count + 1) };
}

/** What the list functions of packages/db give. `limitReached`: more records match than `items` holds. */
export type ListData<T> = { items: T[]; limitReached: boolean };

/**
 * A list with filters. Without a filter it shows `initial`, which came with the page and is renewed after
 * every save; with one it asks the API.
 */
export function useFilteredList<T, F extends string>(url: string, initial: ListData<T>, names: readonly F[]) {
  const empty = Object.fromEntries(names.map((name) => [name, ''])) as Record<F, string>;
  const [filters, setFilters] = useState(empty);
  const isFiltered = names.some((name) => filters[name].trim() !== '');
  const reading = useReading<ListData<T>>(isFiltered ? url : null, filters, initial);
  return {
    filters,
    setFilter: (name: F, value: string) => setFilters((previous) => ({ ...previous, [name]: value })),
    clearFilters: () => setFilters(empty),
    isFiltered,
    ...(isFiltered ? (reading.data ?? initial) : initial),
    loading: isFiltered && reading.loading,
    error: isFiltered ? reading.error : null,
    reload: reading.reload,
  };
}
