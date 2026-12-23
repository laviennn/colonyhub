import Link from 'next/link';

/** Portfolio and testimonials share one menu, so they share their permissions too. */
export function ShowcaseTabs({ current }: { current: 'portfolio' | 'testimonials' }) {
  const tabs = [
    ['portfolio', '/portfolio', 'Work'],
    ['testimonials', '/portfolio?tab=testimoni', 'Testimonials'],
  ] as const;
  return (
    <nav className="cc-actions" aria-label="Portfolio sections">
      {tabs.map(([key, href, label]) => (
        <Link key={key} href={href} className="cc-pill" aria-current={key === current ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
