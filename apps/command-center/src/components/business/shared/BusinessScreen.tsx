'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

const NOTICE_MS = 8_000;

const NoticeContext = createContext<(text: string) => void>(() => {});

/** Says that something was saved, in one place at the bottom of the screen. */
export const useNotice = () => useContext(NoticeContext);

/**
 * Goes around the content of every business page: it marks the language, because the document itself is
 * in English, and it shows the notices.
 */
export function BusinessScreen({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  // A new object each time, so the same text twice is announced and timed twice.
  const notify = useCallback((text: string) => setNotice({ text }), []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <NoticeContext value={notify}>
      <div lang="id" className="cc-biz">
        {children}
        <div role="status" className="cc-notice">
          {notice ? (
            <div className="cc-alert cc-alert--ok cc-notice-card">
              <span>{notice.text}</span>
              <button type="button" className="cc-notice-close" onClick={() => setNotice(null)}>
                Tutup<span className="cc-sr"> pesan</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </NoticeContext>
  );
}
