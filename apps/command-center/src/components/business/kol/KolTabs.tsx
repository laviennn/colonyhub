import Link from 'next/link';

/** The tabs of /kol, by their value of `?bagian=`. */
const KOL_TABS = { kreator: 'Creators', kampanye: 'Campaigns' } as const;

export function KolTabs({ current }: { current: keyof typeof KOL_TABS }) {
  return (
    <nav aria-label="KOL & Creators sections" className="cc-filters">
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
