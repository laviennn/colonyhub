'use client';

import { useId, useState, type ReactNode } from 'react';

const SHOWN = 8;

/** Rows of a list, the first eight until someone asks for all of them. */
export function LongList({ rows, about }: { rows: { key: string; row: ReactNode }[]; about: string }) {
  const [showsAll, setShowsAll] = useState(false);
  const id = useId();
  return (
    <>
      <ul id={id} className="cc-list">
        {(showsAll ? rows : rows.slice(0, SHOWN)).map(({ key, row }) => (
          <li key={key}>{row}</li>
        ))}
      </ul>
      {rows.length > SHOWN ? (
        <button
          type="button"
          className="cc-btn cc-btn--ghost cc-more"
          aria-expanded={showsAll}
          aria-controls={id}
          onClick={() => setShowsAll(!showsAll)}
        >
          {showsAll ? 'Tampilkan lebih sedikit' : `Lihat semua (${rows.length})`}
          <span className="cc-sr"> {about}</span>
        </button>
      ) : null}
    </>
  );
}
