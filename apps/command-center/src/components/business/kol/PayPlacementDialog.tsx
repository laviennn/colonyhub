'use client';

import { useId, useState } from 'react';
import { formatRupiah, type CampaignFund } from '@colonyhub/content/business';
import { FileUpload } from '../FileUpload';
import { RefusalAlert, SidePanel, useMutation, type Refusal } from '../shared';
import type { PlacementView } from './types';

type Props = {
  /** Null keeps it closed. */
  placement: PlacementView | null;
  fund: CampaignFund;
  today: string;
  onClose: () => void;
  onDone: () => void;
};

/** Pays the whole fee: it records the expense in Finance at the same time. */
export function PayPlacementDialog({ placement, ...props }: Props) {
  return (
    <SidePanel open={placement !== null} onClose={props.onClose} title="Bayar honor" variant="dialog">
      {placement ? <PayForm key={placement.id} placement={placement} {...props} /> : null}
    </SidePanel>
  );
}

function PayForm({ placement, fund, today, onClose, onDone }: Props & { placement: PlacementView }) {
  const id = useId();
  const { busy, send } = useMutation();
  const [spentOn, setSpentOn] = useState(today);
  const [proofFileId, setProofFileId] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const issue = refusal?.issues.spentOn;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const answer = await send({
      method: 'POST',
      url: `/api/business/kol-placements/${placement.id}/pay`,
      body: { expectedRevision: placement.revision, spentOn, proofFileId },
    });
    if (answer?.ok) onDone();
    else if (answer) setRefusal(answer);
  };

  return (
    <form className="cc-form" aria-label="Bayar honor" noValidate onSubmit={submit}>
      <p>
        Honor <strong className="cc-anywhere">{placement.kolName}</strong>:{' '}
        <strong>{formatRupiah(placement.agreedFee ?? 0)}</strong>
      </p>
      <p className="cc-ss-muted">
        {fund === 'titipan'
          ? 'Dicatat di Finance dari dana titipan klien, jadi tidak mengurangi net income.'
          : 'Dicatat di Finance sebagai pengeluaran colonyhub.'}{' '}
        Tombol ini hanya mencatat. Transfernya Anda lakukan sendiri.
      </p>
      {refusal && !issue ? <RefusalAlert refusal={refusal} /> : null}
      <div className="cc-field">
        <label htmlFor={id}>Tanggal dibayar</label>
        <input
          id={id}
          type="date"
          className="cc-input"
          data-autofocus
          aria-required
          aria-invalid={issue ? true : undefined}
          aria-describedby={issue ? `${id}-error` : undefined}
          max={today}
          value={spentOn}
          onChange={(event) => setSpentOn(event.target.value)}
        />
        {issue ? (
          <p id={`${id}-error`} role="alert" className="cc-ss-error">
            {issue}
          </p>
        ) : null}
      </div>
      <FileUpload purpose="honor-kol" label="Bukti transfer (opsional)" onUploaded={(file) => setProofFileId(file.id)} />
      <div className="cc-actions cc-form-actions">
        <button type="submit" className="cc-btn cc-btn--navy" aria-disabled={busy}>
          {busy ? 'Menyimpan…' : 'Catat pembayaran'}
        </button>
        <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={busy} onClick={() => (busy ? undefined : onClose())}>
          Batal
        </button>
      </div>
    </form>
  );
}
