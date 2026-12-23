'use client';

import { useState, type ReactNode } from 'react';
import { OPERATION_REUSED, SAVED_ONLY, type Refusal } from './requests';

/** A refusal in words, with what to do next where there is something to do. */
export function RefusalAlert({ refusal, onRetry }: { refusal: Refusal; onRetry?: () => void }) {
  return (
    <div role="alert" className="cc-alert cc-alert--error cc-refusal">
      <p>
        {refusal.message}
        {refusal.correlationId ? ` Kode: ${refusal.correlationId}` : ''}
      </p>
      {refusal.code === 'session_required' ? (
        <a href="/login" target="_blank" rel="noreferrer">
          Masuk lagi di tab baru, lalu kembali ke sini
        </a>
      ) : null}
      {refusal.code === OPERATION_REUSED || refusal.code === SAVED_ONLY ? (
        <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={() => window.location.reload()}>
          Muat ulang halaman
        </button>
      ) : null}
      {onRetry ? (
        <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={onRetry}>
          Coba lagi
        </button>
      ) : null}
    </div>
  );
}

export function LoadingState({ text = 'Memuat…' }: { text?: string }) {
  return (
    <p role="status" className="cc-empty">
      {text}
    </p>
  );
}

export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="cc-empty">
      <p>{children}</p>
      {action}
    </div>
  );
}

/** Shows a long list in steps, so hundreds of rows neither slow the page nor bury what is below. */
export function useSteps<T>(items: T[], step: number) {
  const [limit, setLimit] = useState(step);
  const left = items.length - limit;
  return {
    visible: items.slice(0, limit),
    more:
      left > 0 ? (
        <button type="button" className="cc-btn cc-btn--ghost cc-more" onClick={() => setLimit(limit + step)}>
          Tampilkan {Math.min(step, left)} lagi<span className="cc-more-left"> dari {left}</span>
        </button>
      ) : null,
  };
}

/** Under a list that stops at the limit of the server. */
export function LimitNote({ reached, count }: { reached: boolean; count: number }) {
  return reached ? (
    <p className="cc-ss-muted">Hanya {count} data pertama yang dimuat. Persempit dengan pencarian atau filter.</p>
  ) : null;
}

/** One line of a `<dl className="cc-facts">`. Without a value it says so. */
export function Fact({ term, empty = 'Belum diisi', children }: { term: string; empty?: string; children: ReactNode }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>{children || <span className="cc-fact-empty">{empty}</span>}</dd>
    </div>
  );
}
