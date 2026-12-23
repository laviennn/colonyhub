'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

/** Stands in for a part of the page that could not be read, while the other parts work. */
export function RetrySection({ title }: { title: string }) {
  const router = useRouter();
  const [isLoading, startLoading] = useTransition();
  return (
    <section className="cc-card cc-stack" aria-label={title}>
      <h2 className="cc-card-title">{title}</h2>
      <div role="alert" className="cc-alert cc-alert--error cc-refusal">
        <p>This section could not be loaded.</p>
        <button
          type="button"
          className="cc-btn cc-btn--ghost cc-btn--sm"
          aria-disabled={isLoading}
          onClick={() => (isLoading ? undefined : startLoading(() => router.refresh()))}
        >
          {isLoading ? 'Loading…' : 'Try again'}
          <span className="cc-sr"> {title}</span>
        </button>
      </div>
    </section>
  );
}
