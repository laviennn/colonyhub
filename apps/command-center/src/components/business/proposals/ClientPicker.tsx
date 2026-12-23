'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { SEARCH_MAX } from '@/lib/search-header';
import { LimitNote, RefusalAlert, useReading, type ListData } from '../shared';

export type PickedClient = { id: string; name: string };

/** Finds a client by name. It asks for names only, so it also works for people who may not see clients. */
export function ClientPicker({
  value,
  error,
  onChange,
  url = '/api/business/proposals/clients',
  optional = false,
}: {
  value: PickedClient | null;
  error?: string;
  onChange: (client: PickedClient | null) => void;
  /** The names for this module, because each asks for a permission of its own. */
  url?: string;
  optional?: boolean;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const field = useRef<HTMLDivElement>(null);
  const hasChosen = useRef(false);
  const { data, loading, error: refusal, reload } = useReading<ListData<PickedClient>>(
    value ? null : url,
    { q: query },
  );

  // What had the focus is gone after a choice.
  useEffect(() => {
    if (hasChosen.current) field.current?.querySelector<HTMLElement>('[data-next]')?.focus();
    hasChosen.current = false;
  }, [value]);
  const choose = (client: PickedClient | null) => {
    hasChosen.current = true;
    onChange(client);
  };

  if (value) {
    return (
      <div ref={field} className="cc-field">
        <p className="cc-section-title">Klien</p>
        <div className="cc-picked">
          <span className="cc-anywhere">{value.name}</span>
          <button type="button" data-next className="cc-btn cc-btn--ghost" onClick={() => choose(null)}>
            Ganti<span className="cc-sr"> klien</span>
          </button>
        </div>
      </div>
    );
  }
  const items = data?.items ?? [];
  return (
    <div ref={field} className="cc-field">
      <label htmlFor={id}>
        Klien
        {optional ? <span className="cc-optional"> opsional</span> : null}
      </label>
      <input
        id={id}
        data-next
        data-field="clientId"
        type="search"
        className="cc-input"
        placeholder="Cari nama klien"
        autoComplete="off"
        maxLength={SEARCH_MAX}
        aria-required={optional ? undefined : true}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        // Enter searches; it must not save the form around it.
        onKeyDown={(event) => (event.key === 'Enter' ? event.preventDefault() : undefined)}
      />
      {error ? (
        <p id={`${id}-error`} className="cc-ss-error">
          {error}
        </p>
      ) : null}
      <p role="status" className={items.length === 0 && !refusal ? 'cc-ss-muted' : 'cc-sr'}>
        {loading
          ? 'Memuat klien…'
          : items.length > 0
            ? `${items.length} klien ditemukan.`
            : refusal
              ? ''
              : 'Tidak ada klien dengan nama itu. Klien baru dicatat di Prospek & Klien.'}
      </p>
      {refusal ? <RefusalAlert refusal={refusal} onRetry={reload} /> : null}
      {items.length > 0 ? (
        <ul className="cc-pick-list" aria-label="Hasil pencarian klien">
          {items.map((client) => (
            <li key={client.id}>
              <button type="button" onClick={() => choose(client)}>
                {client.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <LimitNote reached={data?.limitReached ?? false} count={items.length} />
    </div>
  );
}
