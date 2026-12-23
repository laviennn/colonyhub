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
      title="Write off the rest"
      submitLabel="Write off the rest"
      fields={{
        reason: { label: 'Reason', hint: 'For example: a transfer fee was deducted.' },
        writtenOffOn: { label: 'Date', type: 'date', max: today },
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
        The remaining <strong>{formatRupiah(remaining)}</strong> will not be billed again and the invoice is closed.
      </p>
      <p>This amount does not count as income. The write-off can still be undone.</p>
    </ActionDialog>
  );
}
