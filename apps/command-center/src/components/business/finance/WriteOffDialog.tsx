'use client';

import { formatRupiah, todayJakarta } from '@colonyhub/content/business';
import { ActionDialog } from './parts';

/** Closes an invoice with everything that is still open. The server works out how much that is. */
export function WriteOffDialog({
  open,
  invoiceId,
  revision,
  remaining,
  onClose,
  onDone,
}: {
  open: boolean;
  invoiceId: string;
  revision: number;
  remaining: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const today = todayJakarta();
  return (
    <ActionDialog
      open={open}
      title="Hapus sisa tagihan"
      submitLabel="Hapus sisa tagihan"
      fields={{
        reason: { label: 'Alasan', hint: 'Misalnya: potongan biaya transfer.' },
        writtenOffOn: { label: 'Tanggal', type: 'date', max: today },
      }}
      values={{ reason: '', writtenOffOn: today }}
      mutation={(writeOff) => ({
        method: 'POST',
        url: `/api/business/invoices/${invoiceId}/write-off`,
        body: { expectedRevision: revision, writeOff },
      })}
      onClose={onClose}
      onDone={onDone}
    >
      <p>
        Sisa <strong>{formatRupiah(remaining)}</strong> tidak akan ditagih lagi dan invoicenya ditutup.
      </p>
      <p>Jumlah ini tidak dihitung sebagai pemasukan. Penghapusannya masih bisa dibatalkan.</p>
    </ActionDialog>
  );
}
