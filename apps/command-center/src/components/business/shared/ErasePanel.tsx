'use client';

import { useId, useState, type ReactNode } from 'react';
import type { Refusal } from './requests';
import { SidePanel } from './SidePanel';
import { RefusalAlert } from './states';
import { useMutation } from './use-mutation';

const WORD = 'hapus';

type FormProps = {
  /** Whose data goes. */
  name: string;
  url: string;
  body?: Record<string, unknown>;
  /** What is erased, a line each, and what stays. */
  removed: readonly string[];
  kept: string;
  /** What else to know before confirming. */
  children?: ReactNode;
  /** False while that is still being read: nothing can be confirmed yet. */
  isReady?: boolean;
  onClose: () => void;
  onDone: () => void;
};

/** Erases the personal data of someone. Asks for a typed word, because nothing brings the data back. */
export function ErasePanel({ open, ...props }: FormProps & { open: boolean }) {
  return (
    <SidePanel open={open} onClose={props.onClose} title="Hapus data pribadi" variant="dialog">
      <EraseForm key={props.url} {...props} />
    </SidePanel>
  );
}

function EraseForm({ name, url, body = {}, removed, kept, children, isReady = true, onClose, onDone }: FormProps) {
  const id = useId();
  const { busy, send } = useMutation();
  const [typed, setTyped] = useState('');
  const [needsWord, setNeedsWord] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const isTyped = typed.trim().toLowerCase() === WORD;
    setNeedsWord(!isTyped);
    if (!isTyped) return document.getElementById(id)?.focus();
    if (!isReady) return;
    const answer = await send({ method: 'POST', url, body });
    if (!answer) return;
    if (answer.ok) return onDone();
    setRefusal(answer);
  };

  return (
    <form className="cc-form" aria-label="Hapus data pribadi" noValidate onSubmit={submit}>
      <p>
        Data pribadi <strong className="cc-anywhere">{name}</strong> akan dihapus. Ini tidak bisa dibatalkan.
      </p>
      <div>
        <p className="cc-section-title">Yang dihapus</p>
        <ul className="cc-bullets">
          {removed.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      {children}
      <p className="cc-ss-muted">{kept}</p>
      {refusal ? <RefusalAlert refusal={refusal} /> : null}
      <div className="cc-field">
        <label htmlFor={id}>Ketik {WORD} untuk melanjutkan</label>
        <input
          id={id}
          className="cc-input"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          data-autofocus
          aria-invalid={needsWord || undefined}
          aria-describedby={needsWord ? `${id}-error` : undefined}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        {needsWord ? (
          <p id={`${id}-error`} className="cc-ss-error">
            Ketik kata {WORD} dulu.
          </p>
        ) : null}
      </div>
      <div className="cc-actions cc-form-actions">
        <button type="submit" className="cc-btn cc-btn--danger" aria-disabled={busy || !isReady}>
          {busy ? 'Menghapus…' : 'Hapus data pribadi'}
        </button>
        <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={busy} onClick={() => (busy ? undefined : onClose())}>
          Batal
        </button>
      </div>
    </form>
  );
}
