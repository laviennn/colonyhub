'use client';

import Link from 'next/link';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { groupMenus, type AdminMenu } from '@colonyhub/db/menus';

/** The width where the tab bar takes over from the sidebar in command-center.css. */
const PHONE_LAYOUT = '(max-width: 768px)';

/**
 * The menus that have no tab of their own. The caller makes the rest of the page inert while this is
 * open, so Tab stays inside.
 */
export function MobileMoreSheet({
  id,
  open,
  onClose,
  returnFocusRef,
  items,
  isActive,
}: {
  id: string;
  open: boolean;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>;
  items: (AdminMenu & { icon: ReactNode })[];
  isActive: (href: string) => boolean;
}) {
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const returnTo = returnFocusRef.current;
    navRef.current?.querySelector('a')?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const phoneLayout = window.matchMedia(PHONE_LAYOUT);
    document.addEventListener('keydown', onKeyDown);
    phoneLayout.addEventListener('change', onClose);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      phoneLayout.removeEventListener('change', onClose);
      returnTo?.focus({ preventScroll: true });
    };
  }, [open, onClose, returnFocusRef]);

  return (
    <div className={open ? 'cc-sheet is-open' : 'cc-sheet'} inert={!open}>
      <div className="cc-sheet-backdrop" onClick={onClose} />
      <div id={id} className="cc-sheet-panel" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}>
        <div className="cc-sheet-head">
          <h2 id={`${id}-title`} className="cc-card-title">
            Menu lainnya
          </h2>
          <button type="button" className="cc-btn cc-btn--ghost" onClick={onClose}>
            Tutup
          </button>
        </div>
        <nav ref={navRef} className="cc-sheet-nav" aria-labelledby={`${id}-title`}>
          {groupMenus(items).map(({ group, label, items: groupItems }) => (
            <div
              key={group}
              role="group"
              aria-labelledby={label ? `${id}-${group}` : undefined}
              className="cc-sheet-group"
            >
              {label ? (
                <span id={`${id}-${group}`} className="cc-sheet-group-title">
                  {label}
                </span>
              ) : null}
              {groupItems.map((item) => (
                <Link
                  key={item.key}
                  href={item.href}
                  className="cc-sheet-link"
                  aria-current={isActive(item.href) ? 'page' : undefined}
                  onClick={onClose}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>
      </div>
    </div>
  );
}
