'use client';

import { useEffect } from 'react';

/** The address that the page sends to: `/review/<token>` becomes `/api/review/<token>`. */
export const reviewEndpoint = () => `/api${location.pathname}`;

/**
 * Tells colonyhub once that a person has the page in front of them. A page that is loaded ahead or in a
 * tab behind waits until it is seen. Nothing depends on the answer, so the reader never hears about it.
 */
export function OpenedMark() {
  useEffect(() => {
    const tell = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', tell);
      void fetch(reviewEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opened: true }),
      }).catch(() => {});
    };
    document.addEventListener('visibilitychange', tell);
    tell();
    return () => document.removeEventListener('visibilitychange', tell);
  }, []);
  return null;
}
