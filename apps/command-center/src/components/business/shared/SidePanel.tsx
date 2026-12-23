'use client';

import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createPanelGuard } from './panel-guard';

/** --t-base in tokens.css, plus a little, because the content may only go once the panel is out. */
const CLOSE_MS = 300;

type Panel = {
  /** Something was changed without typing, for example with a button that removes a row. */
  touch: () => void;
  /** Nothing typed is left to lose. */
  clean: () => void;
  /** Keeps the panel open during a save. Call what it returns when that has ended. */
  hold: () => () => void;
};
/** What the panel asks before it drops something. */
export type ClosingQuestion = { label: string; text: string; stay: string; leave: string };
const UNSAVED: ClosingQuestion = {
  label: 'Isian belum disimpan',
  text: 'Isian ini belum disimpan. Tutup dan buang isiannya?',
  stay: 'Lanjut mengisi',
  leave: 'Buang isian',
};

const PanelContext = createContext<Panel | null>(null);

/** Null outside a panel. `useMutation` and `RecordFormView` use it, so forms do not have to. */
export const usePanel = () => useContext(PanelContext);

/**
 * A side panel, or a small dialog with `variant="dialog"`; on phones both come from the bottom. While
 * it is open the page behind it is inert. Its content mounts on opening and unmounts after closing, so
 * a form in it always starts fresh.
 *
 * Escape, the backdrop and Tutup ask first when something was typed and not saved, and wait while it is
 * being saved. The parent closes it after a save by setting `open` to false.
 */
export function SidePanel({
  open,
  onClose,
  title,
  variant = 'panel',
  question = UNSAVED,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  variant?: 'panel' | 'dialog';
  /** For a panel in which something else than typed input can get lost. */
  question?: ClosingQuestion;
  children: ReactNode;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const lastField = useRef<HTMLElement>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [isWaiting, setIsWaiting] = useState(false);
  const [guard] = useState(() => createPanelGuard(() => setIsWaiting(false)));
  const [isMounted, setIsMounted] = useState(false);
  const [isOut, setIsOut] = useState(false);
  // Opened again while it still slides out, it would otherwise show the form from before.
  const [wasOpen, setWasOpen] = useState(open);
  const [opening, setOpening] = useState(0);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpening(opening + 1);
  }
  // What it showed last, for the moment it takes to slide out.
  const shown = useRef<{ title: string; children: ReactNode }>({ title, children });
  if (open) shown.current = { title, children };

  const requestClose = (isSure = false) => {
    const next = guard.whenClosing();
    if (next === 'wait') setIsWaiting(true);
    else if (next === 'ask' && !isSure) setIsAsking(true);
    else onClose();
  };
  const goOn = () => {
    setIsAsking(false);
    const field = lastField.current;
    (field?.isConnected ? field : panel.current)?.focus();
  };
  const onEscape = () => (isAsking ? goOn() : requestClose());
  const latestEscape = useRef(onEscape);
  latestEscape.current = onEscape;

  const context = useMemo<Panel>(
    () => ({
      touch: guard.touch,
      clean: () => {
        guard.clean();
        setIsAsking(false);
      },
      hold: guard.hold,
    }),
    [guard],
  );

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
    guard.clean();
    lastField.current = null;
    setIsAsking(false);
    setIsWaiting(false);
    const opener = document.activeElement;
    const page = document.querySelector<HTMLElement>('.cc-shell');
    if (page) page.inert = true;
    const first = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current;
    first?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) latestEscape.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (page) page.inert = false;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [isShown, guard]);

  if (!isMounted) return null;
  return createPortal(
    <div lang="id" className={`cc-panel cc-panel--${variant}${isShown ? ' is-open' : ''}`} inert={!isShown}>
      <div className="cc-panel-backdrop" onClick={() => requestClose()} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="cc-panel-box"
        onInput={guard.touch}
      >
        <div className="cc-panel-head">
          <h2 id={titleId} className="cc-card-title">
            {shown.current.title}
          </h2>
          <button type="button" className="cc-btn cc-btn--ghost" onClick={() => requestClose()}>
            Tutup
          </button>
        </div>
        {isAsking ? (
          <div role="alertdialog" aria-label={question.label} className="cc-panel-ask">
            <p>{question.text}</p>
            <div className="cc-actions">
              <button type="button" className="cc-btn cc-btn--navy" autoFocus onClick={goOn}>
                {question.stay}
              </button>
              <button type="button" className="cc-btn cc-btn--danger" onClick={() => requestClose(true)}>
                {question.leave}
              </button>
            </div>
          </div>
        ) : null}
        {isWaiting ? (
          <p role="status" className="cc-panel-ask">
            Tunggu sebentar, isian ini masih disimpan.
          </p>
        ) : null}
        <div
          className="cc-panel-body"
          onFocus={(event) => {
            lastField.current = event.target;
          }}
        >
          <PanelContext key={opening} value={context}>
            {shown.current.children}
          </PanelContext>
        </div>
      </div>
    </div>,
    document.body,
  );
}
