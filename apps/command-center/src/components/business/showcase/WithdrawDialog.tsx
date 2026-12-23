'use client';

import { useId, useState, type ReactNode } from 'react';
import { RefusalAlert, SidePanel, useMutation, type Refusal } from '../shared';

/** Asks why something goes off the site, because the next person who sees it will want to know. */
export function WithdrawDialog({
  open,
  url,
  onClose,
  onDone,
  children,
}: {
  open: boolean;
  url: string;
  onClose: () => void;
  onDone: () => void;
  /** What happens. */
  children: ReactNode;
}) {
  return (
    <SidePanel open={open} onClose={onClose} title="Tarik dari situs" variant="dialog">
      <WithdrawForm url={url} onClose={onClose} onDone={onDone}>
        {children}
      </WithdrawForm>
    </SidePanel>
  );
}

function WithdrawForm({ url, onClose, onDone, children }: Omit<Parameters<typeof WithdrawDialog>[0], 'open'>) {
  const id = useId();
  const { busy, send } = useMutation();
  const [reason, setReason] = useState('');
  const [isMissing, setIsMissing] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsMissing(!reason.trim());
    if (!reason.trim()) return document.getElementById(id)?.focus();
    const answer = await send({ method: 'POST', url, body: { reason } });
    if (!answer) return;
    if (answer.ok) return onDone();
    setRefusal(answer);
  };
  return (
    <form className="cc-form" aria-label="Tarik dari situs" noValidate onSubmit={submit}>
      <p>{children}</p>
      {refusal ? <RefusalAlert refusal={refusal} /> : null}
      <div className="cc-field">
        <label htmlFor={id}>Alasan</label>
        <input
          id={id}
          className="cc-input"
          autoComplete="off"
          maxLength={300}
          data-autofocus
          aria-required
          aria-invalid={isMissing || undefined}
          aria-describedby={isMissing ? `${id}-error` : undefined}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        {isMissing ? (
          <p id={`${id}-error`} className="cc-ss-error">
            Wajib diisi.
          </p>
        ) : null}
      </div>
      <div className="cc-actions cc-form-actions">
        <button type="submit" className="cc-btn cc-btn--danger" aria-disabled={busy}>
          {busy ? 'Menarik…' : 'Tarik dari situs'}
        </button>
        <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={busy} onClick={() => (busy ? undefined : onClose())}>
          Batal
        </button>
      </div>
    </form>
  );
}
