'use client';

import { useEffect, useRef } from 'react';
import { usePanel } from './SidePanel';

/**
 * Moves the focus after a row was added or removed in a list of a form. The rows need `data-row` with
 * their id and the button that adds one needs `data-add`. Call `focusNext` with the id of the new row, or
 * with null after removing one.
 */
export function useRowFocus<E extends HTMLElement>(rowIds: readonly string[]) {
  const list = useRef<E>(null);
  const next = useRef<{ id: string | null } | null>(null);
  const panel = usePanel();
  const key = rowIds.join(' ');

  // The row or button to go to exists only after the change is in the page.
  useEffect(() => {
    if (!next.current) return;
    const { id } = next.current;
    next.current = null;
    const place = id === null ? '[data-add]' : `[data-row="${id}"] :is(input, textarea, select)`;
    list.current?.querySelector<HTMLElement>(place)?.focus();
  }, [key]);

  return {
    list,
    focusNext: (id: string | null) => {
      next.current = { id };
      // Adding and removing are no typing, but closing a panel must ask about them too.
      panel?.touch();
    },
  };
}
