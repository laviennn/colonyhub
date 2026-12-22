'use client';

import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** --t-base in tokens.css, plus a little, because the content may only go once the panel is out. */
const CLOSE_MS = 300;

const PanelContext = createContext<{ markSaved: () => void } | null>(null);

/** Null outside a panel. `useMutation` uses it, so forms do not have to. */
export const usePanel = () => useContext(PanelContext);

/**
 * A side panel, or a small dialog with `variant="dialog"`; on phones both come from the bottom. While
 * it is open the page behind it is inert. Its content mounts on opening and unmounts after closing, so
 * a form in it always starts fresh.
 *
 * Escape, the backdrop and Tutup ask first when something was typed and not saved. The parent closes it
 * after a save by setting `open` to false.
 */
export function SidePanel({
  open,
  onClose,
  title,
  variant = 'panel',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  variant?: 'panel' | 'dialog';
  children: ReactNode;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const isDirty = useRef(false);
  const [isAsking, setIsAsking] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const [isOut, setIsOut] = useState(false);
  // What it showed last, for the moment it takes to slide out.
  const shown = useRef<{ title: string; children: ReactNode }>({ title, children });
  if (open) shown.current = { title, children };

  const requestClose = () => {
    if (isDirty.current) setIsAsking(true);
    else onClose();
  };
  const latestRequest = useRef(requestClose);
  latestRequest.current = requestClose;

  useEffect(() => {
    if (open) {
      setIsMounted(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setIsMounted(false);
      setIsOut(false);
    }, CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!isMounted) return;
    // Measured in its closed place first, or the browser would show it open without the slide.
    panel.current?.getBoundingClientRect();
    setIsOut(true);
  }, [isMounted]);

  const isShown = open && isOut;
  useEffect(() => {
    if (!isShown) return;
    isDirty.current = false;
    setIsAsking(false);
    const opener = document.activeElement;
    const page = document.querySelector<HTMLElement>('.cc-shell');
    if (page) page.inert = true;
    const first = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current;
    first?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) latestRequest.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (page) page.inert = false;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [isShown]);

  if (!isMounted) return null;
  return createPortal(
    <div lang="id" className={`cc-panel cc-panel--${variant}${isShown ? ' is-open' : ''}`} inert={!isShown}>
      <div className="cc-panel-backdrop" onClick={requestClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="cc-panel-box"
        onInput={() => {
          isDirty.current = true;
        }}
      >
        <div className="cc-panel-head">
          <h2 id={titleId} className="cc-card-title">
            {shown.current.title}
          </h2>
          <button type="button" className="cc-btn cc-btn--ghost" onClick={requestClose}>
            Tutup
          </button>
        </div>
        {isAsking ? (
          <div role="alertdialog" aria-label="Isian belum disimpan" className="cc-panel-ask">
            <p>Isian ini belum disimpan. Tutup dan buang isiannya?</p>
            <div className="cc-actions">
              <button type="button" className="cc-btn cc-btn--navy" autoFocus onClick={() => setIsAsking(false)}>
                Lanjut mengisi
              </button>
              <button type="button" className="cc-btn cc-btn--danger" onClick={onClose}>
                Buang isian
              </button>
            </div>
          </div>
        ) : null}
        <div className="cc-panel-body">
          <PanelContext
            value={{
              markSaved: () => {
                isDirty.current = false;
                setIsAsking(false);
              },
            }}
          >
            {shown.current.children}
          </PanelContext>
        </div>
      </div>
    </div>,
    document.body,
  );
}
