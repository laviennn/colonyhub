'use client';

import type { Person } from '@colonyhub/db';
import {
  labelOf,
  LOCALE_LABELS,
  optionsOf,
  RecordFormView,
  SelectField,
  SOURCE_LABELS,
  TextAreaField,
  TextField,
  useRecordForm,
} from '../shared';
import { CLIENT_KIND_LABELS, CLIENT_STAGE_LABELS } from './labels';
import { ownerOptions } from './owners';
import type { ClientView } from './types';

type Client = ClientView['client'];
type Values = {
  name: string;
  kind: string;
  stage: string;
  locale: string;
  industry: string;
  website: string;
  firstSource: string;
  firstSourceDetail: string;
  ownerId: string;
  billingName: string;
  billingAddress: string;
  taxId: string;
  notes: string;
};

const EMPTY: Values = {
  name: '',
  kind: 'perusahaan',
  stage: 'klien',
  locale: 'id',
  industry: '',
  website: '',
  firstSource: '',
  firstSourceDetail: '',
  ownerId: '',
  billingName: '',
  billingAddress: '',
  taxId: '',
  notes: '',
};

const valuesOf = (client: Client): Values => ({
  name: client.name,
  kind: client.kind,
  stage: client.stage,
  locale: client.locale,
  industry: client.industry ?? '',
  website: client.website ?? '',
  firstSource: client.firstSource,
  firstSourceDetail: client.firstSourceDetail ?? '',
  ownerId: client.ownerId ?? '',
  billingName: client.billingName ?? '',
  billingAddress: client.billingAddress ?? '',
  taxId: client.taxId ?? '',
  notes: client.notes ?? '',
});

/** With `client` it changes that one, without it adds one. */
export function ClientForm({
  client,
  people,
  onSaved,
  onCancel,
}: {
  client?: Client;
  people: Person[];
  onSaved: (client: Client) => void;
  onCancel: () => void;
}) {
  const url = '/api/business/clients';
  const owners = ownerOptions(people, client?.ownerId ?? null);
  const form = useRecordForm<Values, Client>({
    fields: {
      name: { label: 'Nama' },
      kind: { label: 'Jenis', show: labelOf(CLIENT_KIND_LABELS) },
      stage: { label: 'Tahap', show: labelOf(CLIENT_STAGE_LABELS) },
      locale: { label: 'Bahasa dokumen', show: labelOf(LOCALE_LABELS) },
      industry: { label: 'Bidang usaha' },
      website: { label: 'Website' },
      firstSource: { label: 'Sumber pertama', show: labelOf(SOURCE_LABELS) },
      firstSourceDetail: { label: 'Keterangan sumber' },
      ownerId: { label: 'Penanggung jawab', show: labelOf(Object.fromEntries(owners)) },
      billingName: { label: 'Nama di tagihan' },
      billingAddress: { label: 'Alamat tagihan' },
      taxId: { label: 'NPWP' },
      notes: { label: 'Catatan' },
    },
    values: client ? valuesOf(client) : EMPTY,
    revision: client?.revision,
    url: client ? `${url}/${client.id}` : url,
    toBody: (values) => ({ ...values, firstSource: values.firstSource || undefined }),
    latest: {
      url: `${url}/${client?.id}`,
      read: (detail: ClientView) => ({ values: valuesOf(detail.client), revision: detail.client.revision }),
    },
    onSaved,
  });
  return (
    <RecordFormView
      form={form}
      label={client ? 'Ubah klien' : 'Tambah klien'}
      submitLabel="Simpan klien"
      onCancel={onCancel}
    >
      <TextField form={form} name="name" autoFocus inputProps={{ maxLength: 160 }} />
      <div className="cc-form-pair">
        <SelectField form={form} name="kind" options={optionsOf(CLIENT_KIND_LABELS)} />
        <SelectField form={form} name="stage" options={optionsOf(CLIENT_STAGE_LABELS)} />
      </div>
      <SelectField form={form} name="firstSource" empty="Pilih sumber" options={optionsOf(SOURCE_LABELS)} />
      <TextField form={form} name="firstSourceDetail" optional inputProps={{ maxLength: 200 }} />
      <TextField form={form} name="industry" optional inputProps={{ maxLength: 100 }} />
      <TextField
        form={form}
        name="website"
        type="url"
        optional
        inputProps={{ maxLength: 2048, placeholder: 'https://' }}
      />
      <div className="cc-form-pair">
        <SelectField form={form} name="locale" options={optionsOf(LOCALE_LABELS)} />
        <SelectField form={form} name="ownerId" optional empty="Belum ada" options={owners} />
      </div>
      <TextField form={form} name="billingName" optional inputProps={{ maxLength: 160 }} />
      <TextAreaField form={form} name="billingAddress" optional rows={2} />
      <TextField form={form} name="taxId" optional inputProps={{ maxLength: 40 }} />
      <TextAreaField form={form} name="notes" optional rows={4} />
    </RecordFormView>
  );
}
