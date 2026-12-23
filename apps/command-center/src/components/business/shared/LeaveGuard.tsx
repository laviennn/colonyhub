'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { SidePanel } from './SidePanel';

/** The part of the Navigation API used here, which TypeScript does not know yet. */
type NavigateEvent = Event & { navigationType: string; destination: { key: string } };
type Navigation = EventTarget & { traverseTo: (key: string) => unknown };

/** Marks a button that ends the page without being a link, such as the one to sign out. */
const LEAVE_BUTTON = 'button[data-leaves-page]';

/** Where a click on a link leads inside this app, or null when the browser or a new tab handles it. */
function innerAddress(event: MouseEvent): string | null {
  const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
  if (!anchor || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  if ((anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return null;
  const { origin, pathname, search } = window.location;
  if (anchor.origin !== origin || (anchor.pathname === pathname && anchor.search === search)) return null;
  return anchor.pathname + anchor.search + anchor.hash;
}

/**
 * Asks before a page with unsaved input is left: by a link of the app, by a button with
 * `data-leaves-page` and by the back button in a dialog of its own, by closing or reloading the tab in
 * the one of the browser. Browsers without the Navigation API do not ask at the back button.
 */
export function LeaveGuard({ when }: { when: boolean }) {
  const router = useRouter();
  const [leave, setLeave] = useState<{ go: () => void } | null>(null);
  const isSure = useRef(false);

  useEffect(() => {
    if (!when) return;
    isSure.current = false;
    const onUnload = (event: BeforeUnloadEvent) => {
      if (!isSure.current) event.preventDefault();
    };
    const onClick = (event: MouseEvent) => {
      const button = event.target instanceof Element ? event.target.closest<HTMLElement>(LEAVE_BUTTON) : null;
      if (button && !isSure.current) {
        event.preventDefault();
        event.stopPropagation();
        const go = () => {
          button.click();
          // It can fail, and then the page and what was typed are still here.
          isSure.current = false;
        };
        return setLeave({ go });
      }
      const address = innerAddress(event);
      if (address === null || isSure.current) return;
      event.preventDefault();
      setLeave({ go: () => router.push(address) });
    };
    const { navigation } = window as unknown as { navigation?: Navigation };
    const onNavigate = (event: Event) => {
      const { navigationType, destination } = event as NavigateEvent;
      if (navigationType !== 'traverse' || !event.cancelable || isSure.current) return;
      event.preventDefault();
      setLeave({ go: () => void navigation!.traverseTo(destination.key) });
    };
    window.addEventListener('beforeunload', onUnload);
    // On window, so it comes before the overlay in the layout, which counts every click on a link.
    window.addEventListener('click', onClick, true);
    navigation?.addEventListener('navigate', onNavigate);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('click', onClick, true);
      navigation?.removeEventListener('navigate', onNavigate);
    };
  }, [when, router]);

  return (
    <SidePanel open={leave !== null} onClose={() => setLeave(null)} title="Perubahan belum disimpan" variant="dialog">
      <div className="cc-form">
        <p>Jika Anda meninggalkan halaman ini sekarang, perubahan yang belum disimpan akan hilang.</p>
        <div className="cc-actions cc-form-actions">
          <button type="button" className="cc-btn cc-btn--navy" data-autofocus onClick={() => setLeave(null)}>
            Tetap di sini
          </button>
          <button
            type="button"
            className="cc-btn cc-btn--danger"
            onClick={() => {
              isSure.current = true;
              leave?.go();
              setLeave(null);
            }}
          >
            Buang perubahan
          </button>
        </div>
      </div>
    </SidePanel>
  );
}
