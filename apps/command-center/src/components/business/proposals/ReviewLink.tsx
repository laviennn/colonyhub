'use client';

import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import type { ClientLocale } from '@colonyhub/content/business';
import {
  isUnsettled,
  RefusalAlert,
  refreshAfter,
  SidePanel,
  useMutation,
  usePanel,
  whatsappTextHref,
  type ClosingQuestion,
  type Refusal,
} from '../shared';
import { createLinkMaker, reviewUrl, type LinkTarget, type NewLink } from './link-maker';

const NOT_COPIED: ClosingQuestion = {
  label: 'Link not copied yet',
  text: 'This link is only shown now and has not been copied. Close anyway?',
  stay: 'Back to the link',
  leave: 'Close without copying',
};

/** Neutral, and without the link: an address with the link in it would stay in the browser's history. */
const MESSAGES: Record<Subject, Record<ClientLocale, string>> = {
  proposal: {
    id: 'Halo, ini proposal dari colonyhub. Silakan dibuka lewat tautan berikut:\n',
    en: 'Hello, here is your proposal from colonyhub. You can open it with this link:\n',
  },
  deliverable: {
    id: 'Halo, ada hasil kerja dari colonyhub untuk Anda tinjau. Silakan dibuka lewat tautan berikut:\n',
    en: 'Hello, colonyhub has a result for you to review. You can open it with this link:\n',
  },
  content: {
    id: 'Halo, ada rencana konten dari colonyhub untuk Anda setujui. Silakan dibuka lewat tautan berikut:\n',
    en: 'Hello, colonyhub has planned content for you to approve. You can open it with this link:\n',
  },
  report: {
    id: 'Halo, ini laporan bulanan dari colonyhub. Silakan dibuka lewat tautan berikut:\n',
    en: 'Hello, here is your monthly report from colonyhub. You can open it with this link:\n',
  },
  portfolio: {
    id: 'Halo, colonyhub ingin menampilkan hasil kerja kita di situsnya. Mohon tinjau dan beri izin lewat tautan berikut:\n',
    en: 'Hello, colonyhub would like to show our work together on its site. Please review it and decide with this link:\n',
  },
  testimonial: {
    id: 'Halo, colonyhub ingin mendengar pendapat Anda tentang kerja sama kita. Bila berkenan, tulis lewat tautan berikut:\n',
    en: 'Hello, colonyhub would like to hear what you think of our work together. If you like, write it with this link:\n',
  },
};

type Subject = 'proposal' | 'deliverable' | 'content' | 'report' | 'portfolio' | 'testimonial';
const SUBJECTS: Record<Subject, string> = {
  proposal: 'Proposal',
  deliverable: 'Result',
  content: 'Content',
  report: 'Report',
  portfolio: 'Request',
  testimonial: 'Request',
};

/**
 * Makes a link for the client and shows it, once. The link is only in the state of this dialog: not in
 * an address, not in storage and not in any later answer of the server.
 *
 * Keep it mounted above everything that a refresh of the page can replace.
 */
export function ReviewLinkDialog({
  target,
  title,
  submitLabel,
  children,
  ...rest
}: {
  /** Null keeps it closed. */
  target: LinkTarget | null;
  /** What the client gets to see. */
  subject?: Subject;
  title: string;
  submitLabel: string;
  /** False while there is nothing to send yet; `children` say why. */
  canSubmit?: boolean;
  /** What will happen, before it does. */
  children: ReactNode;
  webUrl: string;
  locale: ClientLocale;
  /** Null when this person may not see the number of the client. */
  whatsappDigits: string | null;
  onClose: () => void;
  onDone?: () => void;
  /** For a refusal that has to be solved in the page behind the dialog. Return true to take it. */
  onRefused?: (refusal: Refusal) => boolean;
}) {
  return (
    <SidePanel open={target !== null} onClose={rest.onClose} title={title} variant="dialog" question={NOT_COPIED}>
      {target ? (
        <LinkSteps target={target} submitLabel={submitLabel} {...rest}>
          {children}
        </LinkSteps>
      ) : null}
    </SidePanel>
  );
}

function LinkSteps({
  target,
  subject = 'proposal',
  submitLabel,
  canSubmit = true,
  children,
  webUrl,
  locale,
  whatsappDigits,
  onClose,
  onDone,
  onRefused,
}: Omit<Parameters<typeof ReviewLinkDialog>[0], 'target' | 'title'> & { target: LinkTarget }) {
  const panel = usePanel();
  const { send } = useMutation();
  const [make] = useState(() => createLinkMaker(send, target));
  const [isBusy, setIsBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [isLost, setIsLost] = useState(false);
  const [link, setLink] = useState<NewLink | null>(null);
  const isSending = !('linkId' in target);
  const name = SUBJECTS[subject];
  // This dialog is about something that changed since, so asking again would bring the same answer.
  const isOver = refusal !== null && !isUnsettled(refusal) && refreshAfter(refusal) === 'now';
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isOver) closeButton.current?.focus();
  }, [isOver]);

  const submit = async () => {
    if (isBusy || !canSubmit) return;
    setIsBusy(true);
    const answer = await make();
    setIsBusy(false);
    if (!answer) return;
    if (answer.ok) {
      setLink(answer.value);
      panel?.touch();
      return onDone?.();
    }
    if (onRefused?.(answer)) return;
    setRefusal(answer);
    if (isUnsettled(answer)) setIsLost(true);
  };

  if (link) {
    return <LinkShown url={reviewUrl(webUrl, link.rawToken)} text={MESSAGES[subject][locale]} digits={whatsappDigits} />;
  }
  return (
    <div className="cc-form">
      {isLost && refusal ? (
        <div role="alert" className="cc-alert cc-alert--error cc-refusal">
          <p>
            <strong>The answer of the server did not arrive.</strong>{' '}
            {isSending
              ? `${name} may have been sent already, but its link could not be shown.`
              : 'A new link may have been created, and the old link may no longer work.'}{' '}
            {isOver
              ? null
              : `Choose Create new link to get it.${isSending ? ` ${name} will not be sent twice.` : ''}`}
          </p>
          {isUnsettled(refusal) ? null : <p>{refusal.message}</p>}
        </div>
      ) : refusal ? (
        <RefusalAlert refusal={refusal} />
      ) : (
        children
      )}
      {isOver ? <p>{isSending ? 'Close this, check the content, then send again.' : 'Close this, then check the link.'}</p> : null}
      <div className="cc-actions cc-form-actions">
        {isOver ? null : (
          <button type="button" className="cc-btn cc-btn--navy" aria-disabled={isBusy || !canSubmit} onClick={submit}>
            {isBusy ? 'One moment…' : isLost ? 'Create new link' : submitLabel}
          </button>
        )}
        <button
          ref={closeButton}
          type="button"
          className="cc-btn cc-btn--ghost"
          aria-disabled={isBusy}
          onClick={() => (isBusy ? undefined : onClose())}
        >
          {isLost || isOver ? 'Close' : 'Cancel'}
        </button>
      </div>
    </div>
  );
}

function LinkShown({ url, text, digits }: { url: string; text: string; digits: string | null }) {
  const id = useId();
  const panel = usePanel();
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{ isOk: boolean; text: string } | null>(null);
  const hasCopied = useRef(false);

  // The button that was used is gone.
  useEffect(() => {
    input.current?.focus();
  }, []);

  const onCopied = () => {
    hasCopied.current = true;
    panel?.clean();
  };
  const select = () => {
    input.current?.focus();
    input.current?.select();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      onCopied();
      setStatus({ isOk: true, text: 'Link copied.' });
    } catch {
      select();
      setStatus({ isOk: false, text: 'The browser does not allow copying. The link is selected, copy it yourself.' });
    }
  };
  /** The old way to copy, because it answers at once: a new tab that has to wait is blocked by some browsers. */
  const copyAndOpen = (event: MouseEvent<HTMLAnchorElement>) => {
    const link = event.currentTarget;
    select();
    if (document.execCommand('copy')) {
      onCopied();
      link.focus();
      setStatus({ isOk: true, text: 'Link copied. Paste it into the WhatsApp message.' });
    } else if (!hasCopied.current) {
      event.preventDefault();
      setStatus({
        isOk: false,
        text: 'The browser does not allow copying. The link is selected: copy it yourself, then open WhatsApp again from here.',
      });
    }
  };

  return (
    <div className="cc-form">
      <div className="cc-field">
        <label htmlFor={id}>Link for the client</label>
        <input
          ref={input}
          id={id}
          className="cc-input"
          readOnly
          autoComplete="off"
          value={url}
          aria-describedby={`${id}-hint`}
          onFocus={(event) => event.target.select()}
          onCopy={onCopied}
        />
        <p id={`${id}-hint`} className="cc-ss-muted">
          The link is only shown now. If it gets lost, create a new link; the old one then stops working.
        </p>
      </div>
      <div className="cc-actions">
        <button type="button" className="cc-btn cc-btn--navy" onClick={copy}>
          Copy link
        </button>
        <a
          className="cc-btn cc-btn--ghost"
          href={whatsappTextHref(digits, text)}
          target="_blank"
          rel="noreferrer"
          onClick={copyAndOpen}
        >
          Copy and open WhatsApp<span className="cc-sr"> (new tab)</span>
        </a>
      </div>
      <p role="status" className={status ? `cc-alert ${status.isOk ? 'cc-alert--ok' : 'cc-alert--error'}` : 'cc-sr'}>
        {status?.text}
      </p>
      <p className="cc-ss-muted">
        The link is not part of the WhatsApp message, so paste it yourself.{digits ? '' : ' Choose the recipient there.'}{' '}
        colonyhub does not send anything by itself.
      </p>
    </div>
  );
}
