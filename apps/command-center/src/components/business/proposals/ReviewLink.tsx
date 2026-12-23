'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { ClientLocale } from '@colonyhub/content/business';
import {
  isUnsettled,
  RefusalAlert,
  SidePanel,
  useMutation,
  usePanel,
  whatsappTextHref,
  type ClosingQuestion,
  type Refusal,
} from '../shared';
import { createLinkMaker, reviewUrl, type NewLink } from './link-maker';

const NOT_COPIED: ClosingQuestion = {
  label: 'Tautan belum disalin',
  text: 'Tautan ini hanya ditampilkan sekarang dan belum disalin. Tutup saja?',
  stay: 'Kembali ke tautan',
  leave: 'Tutup tanpa menyalin',
};

/** Neutral, and without the link: an address with the link in it would stay in the browser's history. */
const MESSAGES: Record<ClientLocale, string> = {
  id: 'Halo, ini proposal dari colonyhub. Silakan dibuka lewat tautan berikut:\n',
  en: 'Hello, here is your proposal from colonyhub. You can open it with this link:\n',
};

export type LinkTarget = Parameters<typeof createLinkMaker>[1];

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
  title: string;
  submitLabel: string;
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
  submitLabel,
  children,
  webUrl,
  locale,
  whatsappDigits,
  onClose,
  onDone,
  onRefused,
}: Omit<Parameters<typeof ReviewLinkDialog>[0], 'target' | 'title'> & { target: LinkTarget }) {
  const router = useRouter();
  const panel = usePanel();
  const { send } = useMutation();
  const [make] = useState(() => createLinkMaker(send, target));
  const [isBusy, setIsBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [isLost, setIsLost] = useState(false);
  const [link, setLink] = useState<NewLink | null>(null);
  const isSending = 'proposalId' in target;

  const submit = async () => {
    if (isBusy) return;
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
    // The page behind may be out of date: something was stored after all, or changed by someone else.
    router.refresh();
  };

  if (link) {
    return <LinkShown url={reviewUrl(webUrl, link.rawToken)} text={MESSAGES[locale]} digits={whatsappDigits} />;
  }
  return (
    <div className="cc-form">
      {isLost && refusal ? (
        <div role="alert" className="cc-alert cc-alert--error cc-refusal">
          <p>
            <strong>Jawaban server tidak sampai.</strong>{' '}
            {isSending
              ? 'Proposal ini mungkin sudah terkirim, tetapi tautannya belum sempat ditampilkan.'
              : 'Tautan baru mungkin sudah dibuat, dan tautan lama mungkin sudah tidak berlaku.'}{' '}
            Pilih Buat tautan baru untuk mendapatkannya.{isSending ? ' Proposal tidak akan terkirim dua kali.' : ''}
          </p>
          {isUnsettled(refusal) ? null : <p>{refusal.message}</p>}
        </div>
      ) : refusal ? (
        <RefusalAlert refusal={refusal} />
      ) : (
        children
      )}
      <div className="cc-actions cc-form-actions">
        <button type="button" className="cc-btn cc-btn--navy" aria-disabled={isBusy} onClick={submit}>
          {isBusy ? 'Sebentar…' : isLost ? 'Buat tautan baru' : submitLabel}
        </button>
        <button
          type="button"
          className="cc-btn cc-btn--ghost"
          aria-disabled={isBusy}
          onClick={() => (isBusy ? undefined : onClose())}
        >
          {isLost ? 'Tutup' : 'Batal'}
        </button>
      </div>
    </div>
  );
}

function LinkShown({ url, text, digits }: { url: string; text: string; digits: string | null }) {
  const id = useId();
  const panel = usePanel();
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');

  // The button that was used is gone.
  useEffect(() => {
    input.current?.focus();
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      panel?.clean();
      setStatus('Tautan disalin.');
    } catch {
      input.current?.focus();
      input.current?.select();
      setStatus('Browser tidak mengizinkan penyalinan. Tautannya sudah dipilih, salin sendiri.');
    }
  };

  return (
    <div className="cc-form">
      <div className="cc-field">
        <label htmlFor={id}>Tautan untuk klien</label>
        <input
          ref={input}
          id={id}
          className="cc-input"
          readOnly
          value={url}
          aria-describedby={`${id}-hint`}
          onFocus={(event) => event.target.select()}
          onCopy={() => panel?.clean()}
        />
        <p id={`${id}-hint`} className="cc-ss-muted">
          Tautan hanya ditampilkan sekarang. Jika hilang, buat tautan baru; tautan lama akan berhenti berlaku.
        </p>
      </div>
      <div className="cc-actions">
        <button type="button" className="cc-btn cc-btn--navy" onClick={copy}>
          Salin tautan
        </button>
        <a className="cc-btn cc-btn--ghost" href={whatsappTextHref(digits, text)} target="_blank" rel="noreferrer">
          Buka WhatsApp<span className="cc-sr"> (tab baru)</span>
        </a>
      </div>
      <p role="status" className={status ? 'cc-alert cc-alert--ok' : 'cc-sr'}>
        {status}
      </p>
      <p className="cc-ss-muted">
        Salin dulu, lalu tempel tautannya di WhatsApp.{digits ? '' : ' Pilih penerimanya di sana.'} colonyhub tidak
        mengirim apa pun sendiri.
      </p>
    </div>
  );
}
