'use client';

import { useRef } from 'react';
import { formatRupiah, parseRupiah, todayJakarta } from '@colonyhub/content/business';
import { FileUpload } from '../FileUpload';
import {
  CheckField,
  ChoiceField,
  formatDate,
  optionsOf,
  RecordFormView,
  rupiahText,
  TextField,
  useRecordForm,
} from '../shared';
import { METHOD_LABELS } from './labels';
import { AMOUNT_HELP } from './lines';
import { AmountField, localRefusal } from './parts';

type Values = {
  receivedOn: string;
  cashAmount: string;
  hasWithheld: boolean;
  withheldAmount: string;
  method: string;
  reference: string;
  proofFileId: string;
  allowDuplicate: boolean;
};

/** An empty field counts as nothing, a text that is not one clear amount as null. */
const amountOf = (text: string) => (text.trim() === '' ? 0 : parseRupiah(text));

export function PaymentForm({
  invoiceId,
  remaining,
  onSaved,
  onCancel,
}: {
  invoiceId: string;
  remaining: number;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const today = todayJakarta();
  const form = useRecordForm<Values, unknown>({
    fields: {
      receivedOn: { label: 'Diterima pada', show: formatDate },
      cashAmount: { label: 'Uang yang diterima (Rp)' },
      hasWithheld: { label: 'Ada pajak yang dipotong klien' },
      withheldAmount: { label: 'Pajak yang dipotong (Rp)' },
      method: { label: 'Cara bayar' },
      reference: { label: 'Nomor atau berita transfer' },
      proofFileId: { label: 'Bukti' },
      allowDuplicate: { label: 'Ini memang pembayaran yang berbeda, tetap catat' },
    },
    values: {
      receivedOn: today,
      cashAmount: rupiahText(remaining),
      hasWithheld: false,
      withheldAmount: '',
      method: 'transfer',
      reference: '',
      proofFileId: '',
      allowDuplicate: false,
    },
    url: `/api/business/invoices/${invoiceId}/payments`,
    prepare: async ({ receivedOn, cashAmount, withheldAmount }) =>
      localRefusal({
        ...(receivedOn ? {} : { receivedOn: 'Wajib diisi.' }),
        ...(amountOf(cashAmount) === null ? { cashAmount: AMOUNT_HELP } : {}),
        ...(amountOf(withheldAmount) === null ? { withheldAmount: AMOUNT_HELP } : {}),
      }),
    toBody: ({ receivedOn, cashAmount, withheldAmount, method, reference, proofFileId, allowDuplicate }) => ({
      receivedOn,
      cashAmount: amountOf(cashAmount),
      withheldAmount: amountOf(withheldAmount),
      method,
      reference: reference.trim() || null,
      proofFileId: proofFileId || null,
      ...(allowDuplicate && { allowDuplicate }),
    }),
    onSaved,
  });
  const { values, set } = form;
  /** What the client settles with this payment. The tax is a part of it, so the cash follows the tax. */
  const whole = useRef(remaining);
  const shown: typeof form = {
    ...form,
    set: (name, value) => {
      set(name, value);
      if (name === 'cashAmount') {
        whole.current = (amountOf(value as string) ?? 0) + (amountOf(values.withheldAmount) ?? 0);
      }
      if (name === 'withheldAmount') {
        const withheld = amountOf(value as string);
        if (withheld !== null) set('cashAmount', rupiahText(Math.max(whole.current - withheld, 0)));
      }
      if (name === 'hasWithheld' && !value) {
        set('withheldAmount', '');
        set('cashAmount', rupiahText(whole.current));
      }
    },
  };
  const cash = amountOf(values.cashAmount);
  const withheld = amountOf(values.withheldAmount);
  const askDuplicate = form.refusal?.code === 'possible_duplicate' || values.allowDuplicate;
  return (
    <RecordFormView form={shown} label="Catat pembayaran" submitLabel="Simpan pembayaran" onCancel={onCancel}>
      <p>
        Sisa tagihan <strong>{formatRupiah(remaining)}</strong>
      </p>
      <AmountField form={shown} name="cashAmount" autoFocus />
      <CheckField form={shown} name="hasWithheld" />
      {values.hasWithheld ? (
        <>
          <AmountField form={shown} name="withheldAmount" />
          <p role="status" className="cc-fin-total">
            {cash === null || withheld === null ? (
              'Jumlahnya belum bisa dihitung.'
            ) : (
              <>
                Diterima dan dipotong: <strong>{formatRupiah(cash + withheld)}</strong>
              </>
            )}
          </p>
        </>
      ) : null}
      <TextField form={shown} name="receivedOn" type="date" inputProps={{ max: today }} />
      <ChoiceField form={shown} name="method" options={optionsOf(METHOD_LABELS)} />
      <TextField form={shown} name="reference" optional inputProps={{ maxLength: 200 }} />
      <FileUpload purpose="pembayaran" label="Bukti (opsional)" onUploaded={({ id }) => set('proofFileId', id)} />
      {form.issues.proofFileId ? <p className="cc-ss-error">{form.issues.proofFileId}</p> : null}
      {askDuplicate ? <CheckField form={shown} name="allowDuplicate" /> : null}
    </RecordFormView>
  );
}
