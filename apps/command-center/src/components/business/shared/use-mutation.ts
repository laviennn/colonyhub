'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { oneAtATime } from './one-at-a-time';
import { refreshAfter, refreshPage } from './refresh';
import { createSender, type Answer, type Mutation } from './requests';
import { usePanel } from './SidePanel';

/**
 * Sends one change at a time. The page loads its data again when `refreshAfter` says so, so lists and
 * details around the form are up to date without any work of their own. Do not refresh next to it.
 */
export function useMutation() {
  const [busy, setBusy] = useState(false);
  const around = { router: useRouter(), panel: usePanel() };
  const latest = useRef(around);
  useEffect(() => {
    latest.current = around;
  });
  const isUnsure = useRef(false);
  useEffect(
    () => () => {
      if (isUnsure.current) refreshPage(latest.current.router);
    },
    [],
  );

  const [send] = useState(() => {
    const sendOnce = createSender();
    return oneAtATime(async (mutation: Mutation): Promise<Answer<unknown>> => {
      const { router, panel } = latest.current;
      const release = panel?.hold();
      try {
        const answer = await sendOnce(mutation);
        if (answer.ok) panel?.clean();
        const refresh = refreshAfter(answer);
        isUnsure.current = refresh === 'later';
        if (refresh === 'now') refreshPage(router);
        return answer;
      } finally {
        release?.();
      }
    }, setBusy);
  });
  return {
    busy,
    /** Null when another change is still on its way, for example after a double click. */
    send: send as <T>(mutation: Mutation) => Promise<Answer<T> | null>,
  };
}
