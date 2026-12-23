'use client';

import { shiftDate, todayJakarta } from '@colonyhub/content/business';
import {
  CheckField,
  ChoiceField,
  formatDate,
  labelOf,
  optionsOf,
  RecordFormView,
  rupiahText,
  rupiahValue,
  SelectField,
  TextField,
  useRecordForm,
} from '../shared';
import { RENEWAL_KIND_LABELS, RENEWAL_PAYER_LABELS, RENEWAL_STATUS_LABELS } from './labels';
import type { RenewalItem, SavedRenewal } from './types';

const URL = '/api/business/renewals';
const OWN = 'colonyhub sendiri';
const REMIND_DAYS = [60, 30, 14, 7, 1];

/** Who a renewal can belong to, next to colonyhub itself. */
export type ClientOption = readonly [id: string, name: string];

type FormProps = { onSaved: (renewal: SavedRenewal) => void; onCancel: () => void };

type Values = {
  clientId: string;
  kind: string;
  name: string;
  vendor: string;
  expiresOn: string;
  cost: string;
  payer: string;
  autoRenew: boolean;
  remindDays: string[];
  status: string;
};

const valuesOf = (renewal: RenewalItem): Values => ({
  clientId: renewal.clientId ?? '',
  kind: renewal.kind,
  name: renewal.name,
  vendor: renewal.vendor ?? '',
  expiresOn: renewal.expiresOn,
  cost: rupiahText(renewal.cost),
  payer: renewal.payer,
  autoRenew: renewal.autoRenew,
  remindDays: renewal.remindDays.map(String),
  status: renewal.status,
});

const latestOf = <V,>(renewal: RenewalItem | undefined, read: (latest: RenewalItem) => V) => ({
  url: `${URL}/${renewal?.id}`,
  read: (latest: RenewalItem) => ({ values: read(latest), revision: latest.revision }),
});

/** With `renewal` it changes that one, without it adds one. `clientId` fixes who it belongs to. */
export function RenewalForm({
  renewal,
  clientId,
  clientOptions,
  onSaved,
  onCancel,
}: FormProps & { renewal?: RenewalItem; clientId?: string; clientOptions: ClientOption[] }) {
  // The list of clients has a limit, so the current one may not be in it.
  const isListed = !renewal?.clientId || clientOptions.some(([id]) => id === renewal.clientId);
  const owners = isListed ? clientOptions : [[renewal.clientId!, renewal.clientName ?? ''] as const, ...clientOptions];
  const days = [...new Set([...REMIND_DAYS, ...(renewal?.remindDays ?? [])])].sort((a, b) => b - a);
  const form = useRecordForm<Values, SavedRenewal>({
    fields: {
      clientId: { label: 'Milik', show: (id) => (id ? labelOf(Object.fromEntries(owners))(id) : OWN) },
      kind: { label: 'Jenis', show: labelOf(RENEWAL_KIND_LABELS) },
      name: { label: 'Nama' },
      vendor: { label: 'Penyedia' },
      expiresOn: { label: 'Berakhir pada', show: formatDate },
      cost: { label: 'Biaya (Rp)' },
      payer: { label: 'Dibayar oleh', show: labelOf(RENEWAL_PAYER_LABELS) },
      autoRenew: { label: 'Diperpanjang otomatis oleh penyedia' },
      remindDays: { label: 'Ingatkan sebelum berakhir', show: (day) => `${day} hari` },
      status: { label: 'Status', show: labelOf(RENEWAL_STATUS_LABELS) },
    },
    values: renewal
      ? valuesOf(renewal)
      : {
          clientId: clientId ?? '',
          kind: 'domain',
          name: '',
          vendor: '',
          expiresOn: '',
          cost: '',
          payer: 'klien',
          autoRenew: false,
          remindDays: ['30', '14', '7'],
          status: 'aktif',
        },
    revision: renewal?.revision,
    url: renewal ? `${URL}/${renewal.id}` : URL,
    toBody: (values) => ({
      ...values,
      clientId: values.clientId || null,
      cost: rupiahValue(values.cost),
      remindDays: values.remindDays.map(Number).sort((a, b) => b - a),
    }),
    latest: latestOf(renewal, valuesOf),
    onSaved,
  });
  return (
    <RecordFormView
      form={form}
      label={renewal ? 'Ubah perpanjangan' : 'Tambah perpanjangan'}
      submitLabel="Simpan perpanjangan"
      onCancel={onCancel}
    >
      <ChoiceField form={form} name="kind" options={optionsOf(RENEWAL_KIND_LABELS)} />
      <TextField
        form={form}
        name="name"
        autoFocus
        inputProps={{ maxLength: 160, placeholder: 'Contoh: contoh.com, atau kontrak perawatan' }}
      />
      {clientId === undefined ? <SelectField form={form} name="clientId" empty={OWN} options={owners} /> : null}
      <TextField form={form} name="expiresOn" type="date" />
      <TextField form={form} name="vendor" optional inputProps={{ maxLength: 100 }} />
      <div className="cc-form-pair">
        <TextField
          form={form}
          name="cost"
          optional
          hint="Angka saja, contoh 250.000."
          inputProps={{ inputMode: 'numeric', maxLength: 20 }}
        />
        <SelectField form={form} name="payer" options={optionsOf(RENEWAL_PAYER_LABELS)} />
      </div>
      <ChoiceField form={form} name="remindDays" options={days.map((day) => [String(day), `${day} hari`] as const)} />
      <CheckField form={form} name="autoRenew" />
      {renewal ? <SelectField form={form} name="status" options={optionsOf(RENEWAL_STATUS_LABELS)} /> : null}
    </RecordFormView>
  );
}

/** Asks for the new date only. It starts from one year later, the usual period. */
export function ExtendForm({ renewal, onSaved, onCancel }: FormProps & { renewal: RenewalItem }) {
  const form = useRecordForm<{ expiresOn: string }, SavedRenewal>({
    fields: { expiresOn: { label: 'Berlaku sampai', show: formatDate } },
    values: { expiresOn: renewal.expiresOn },
    draft: { expiresOn: shiftDate(renewal.expiresOn, { months: 12 }) },
    revision: renewal.revision,
    url: `${URL}/${renewal.id}/extend`,
    toBody: (values) => values,
    latest: latestOf(renewal, ({ expiresOn }) => ({ expiresOn })),
    onSaved,
  });
  const { expiresOn: current } = form.stored;
  return (
    <RecordFormView form={form} label="Sudah diperpanjang" submitLabel="Simpan tanggal baru" onCancel={onCancel}>
      <p>
        <strong className="cc-anywhere">{renewal.name}</strong>{' '}
        {current < todayJakarta() ? 'sudah berakhir' : 'berakhir'} {formatDate(current)}.
      </p>
      <TextField
        form={form}
        name="expiresOn"
        type="date"
        autoFocus
        hint="Harus lebih lambat dari tanggal lama."
        inputProps={{ min: shiftDate(current, { days: 1 }) }}
      />
    </RecordFormView>
  );
}
