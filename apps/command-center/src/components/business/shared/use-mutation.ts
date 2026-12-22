'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import { createSender, type Answer, type Mutation } from './requests';
import { usePanel } from './SidePanel';

/**
 * Sends one change at a time. After a success the page loads its data again, so lists and details
 * around the form are up to date without any work of their own.
 */
export function useMutation() {
  const router = useRouter();
  const panel = usePanel();
  const sender = useRef<ReturnType<typeof createSender>>(null);
  const isSending = useRef(false);
  const [busy, setBusy] = useState(false);

  const markSaved = panel?.markSaved;
  /** Null when another change is still on its way, for example after a double click. */
  const send = useCallback(
    async <T>(mutation: Mutation): Promise<Answer<T> | null> => {
      if (isSending.current) return null;
      isSending.current = true;
      setBusy(true);
      sender.current ??= createSender();
      const answer = await sender.current<T>(mutation);
      isSending.current = false;
      setBusy(false);
      if (answer.ok) {
        markSaved?.();
        router.refresh();
      }
      return answer;
    },
    [markSaved, router],
  );
  return { busy, send };
}
