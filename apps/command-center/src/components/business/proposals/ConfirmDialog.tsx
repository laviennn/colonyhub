'use client';

import { useState, type ReactNode } from 'react';
import { RefusalAlert, SidePanel, useMutation, type Mutation, type Refusal } from '../shared';

type Props = {
  open: boolean;
  title: string;
  submitLabel: string;
  /** Leaves everything as it is. */
  cancelLabel?: string;
  isDanger?: boolean;
  children: ReactNode;
  onClose: () => void;
  onDone: () => void;
  /** Sent on confirming. Without it, confirming is all there is to do. */
  mutation?: Mutation;
};

/** Says what will happen and asks once. */
export function ConfirmDialog(props: Props) {
  return (
    <SidePanel open={props.open} onClose={props.onClose} title={props.title} variant="dialog">
      <Confirm {...props} />
    </SidePanel>
  );
}

function Confirm({ submitLabel, cancelLabel = 'Cancel', isDanger, children, onClose, onDone, mutation }: Props) {
  const { busy, send } = useMutation();
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const submit = async () => {
    if (!mutation) return onDone();
    const answer = await send(mutation);
    if (!answer) return;
    if (answer.ok) return onDone();
    setRefusal(answer);
  };
  return (
    <div className="cc-form">
      {children}
      {refusal ? <RefusalAlert refusal={refusal} /> : null}
      <div className="cc-actions cc-form-actions">
        <button
          type="button"
          className={`cc-btn ${isDanger ? 'cc-btn--danger' : 'cc-btn--navy'}`}
          aria-disabled={busy}
          onClick={submit}
        >
          {busy ? 'One moment…' : submitLabel}
        </button>
        <button
          type="button"
          className="cc-btn cc-btn--ghost"
          aria-disabled={busy}
          onClick={() => (busy ? undefined : onClose())}
        >
          {cancelLabel}
        </button>
      </div>
    </div>
  );
}
