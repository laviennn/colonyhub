import Link from 'next/link';

/** The tabs of /kol, by their value of `?bagian=`. */
const KOL_TABS = { kreator: 'Kreator', kampanye: 'Kampanye' } as const;

export function KolTabs({ current }: { current: keyof typeof KOL_TABS }) {
  return (
    <nav aria-label="Bagian KOL & Kreator" className="cc-filters">
      {Object.entries(KOL_TABS).map(([tab, label]) => (
        <Link
          key={tab}
          href={tab === 'kreator' ? '/kol' : `/kol?bagian=${tab}`}
          className="cc-pill"
          aria-current={tab === current ? 'page' : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
