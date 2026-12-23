'use client';

import { useId, useState, type ReactNode } from 'react';
import { RefusalAlert, SidePanel, useMutation, type Refusal } from '../shared';

/** Asks why something goes off the site, because the next person who sees it will want to know. */
export function WithdrawDialog({
  open,
  url,
  title = 'Take off the site',
  onClose,
  onDone,
  children,
}: {
  open: boolean;
  url: string;
  title?: string;
  onClose: () => void;
  onDone: () => void;
  /** What happens. */
  children: ReactNode;
}) {
  return (
    <SidePanel open={open} onClose={onClose} title={title} variant="dialog">
      <WithdrawForm title={title} url={url} onClose={onClose} onDone={onDone}>
        {children}
      </WithdrawForm>
    </SidePanel>
  );
}

function WithdrawForm({ title, url, onClose, onDone, children }: Omit<Parameters<typeof WithdrawDialog>[0], 'open'>) {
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
    <form className="cc-form" aria-label={title} noValidate onSubmit={submit}>
      <p>{children}</p>
      {refusal ? <RefusalAlert refusal={refusal} /> : null}
      <div className="cc-field">
        <label htmlFor={id}>Reason</label>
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
            Required.
          </p>
        ) : null}
      </div>
      <div className="cc-actions cc-form-actions">
        <button type="submit" className="cc-btn cc-btn--danger" aria-disabled={busy}>
          {busy ? 'Taking off…' : title}
        </button>
        <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={busy} onClick={() => (busy ? undefined : onClose())}>
          Cancel
        </button>
      </div>
    </form>
  );
}
