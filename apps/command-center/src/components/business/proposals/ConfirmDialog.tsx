'use client';

import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { isUnsettled, RefusalAlert, SidePanel, useMutation, type Mutation, type Refusal } from '../shared';

type Props = {
  open: boolean;
  title: string;
  submitLabel: string;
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

function Confirm({ submitLabel, isDanger, children, onClose, onDone, mutation }: Props) {
  const router = useRouter();
  const { busy, send } = useMutation();
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const submit = async () => {
    if (!mutation) return onDone();
    const answer = await send(mutation);
    if (!answer) return;
    if (answer.ok) return onDone();
    setRefusal(answer);
    // What the page shows is out of date, unless nothing arrived at all.
    if (!isUnsettled(answer)) router.refresh();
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
          {busy ? 'Sebentar…' : submitLabel}
        </button>
        <button
          type="button"
          className="cc-btn cc-btn--ghost"
          aria-disabled={busy}
          onClick={() => (busy ? undefined : onClose())}
        >
          Batal
        </button>
      </div>
    </div>
  );
}
