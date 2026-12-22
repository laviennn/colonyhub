'use client';

import { formatWhatsappDisplay } from '@colonyhub/content/business';
import { CheckField, RecordFormView, TextField, useRecordForm, type Fields } from '../shared';
import type { ClientView, ContactView } from './types';

type Values = {
  name: string;
  roleTitle: string;
  whatsappDigits: string;
  email: string;
  isPrimary: boolean;
  isBilling: boolean;
};

const FIELDS: Fields<Values> = {
  name: { label: 'Nama' },
  roleTitle: { label: 'Jabatan' },
  whatsappDigits: { label: 'Nomor WhatsApp' },
  email: { label: 'Email' },
  isPrimary: { label: 'Kontak utama' },
  isBilling: { label: 'Menerima tagihan' },
};

const valuesOf = (contact: ContactView): Values => ({
  name: contact.name,
  roleTitle: contact.roleTitle ?? '',
  whatsappDigits: contact.whatsappDigits ? formatWhatsappDisplay(contact.whatsappDigits) : '',
  email: contact.email ?? '',
  isPrimary: contact.isPrimary,
  isBilling: contact.isBilling,
});

const EMPTY: Values = { name: '', roleTitle: '', whatsappDigits: '', email: '', isPrimary: false, isBilling: false };

/** With `contact` it changes that one, without it adds one, starting from `draft`. */
export function ContactForm({
  clientId,
  contact,
  draft,
  onSaved,
  onCancel,
  cancelLabel,
}: {
  clientId: string;
  contact?: ContactView;
  draft?: Partial<Values>;
  onSaved: () => void;
  onCancel: () => void;
  cancelLabel?: string;
}) {
  const url = `/api/business/clients/${clientId}/contacts`;
  const form = useRecordForm<Values, unknown>({
    fields: FIELDS,
    values: contact ? valuesOf(contact) : EMPTY,
    draft,
    revision: contact?.revision,
    url: contact ? `${url}/${contact.id}` : url,
    toBody: (values) => values,
    latest: {
      url: `/api/business/clients/${clientId}`,
      read: (detail: ClientView) => {
        const latest = detail.contacts.find(({ id }) => id === contact?.id);
        return latest ? { values: valuesOf(latest), revision: latest.revision } : null;
      },
    },
    onSaved,
  });
  const isPrimary = contact !== undefined && form.stored.isPrimary;
  return (
    <RecordFormView
      form={form}
      label={contact ? 'Ubah kontak' : 'Tambah kontak'}
      submitLabel="Simpan kontak"
      onCancel={onCancel}
      cancelLabel={cancelLabel}
    >
      <TextField form={form} name="name" autoFocus inputProps={{ maxLength: 160 }} />
      <TextField form={form} name="roleTitle" optional inputProps={{ maxLength: 100 }} />
      <TextField
        form={form}
        name="whatsappDigits"
        type="tel"
        optional
        hint="Nomor luar negeri diawali tanda +."
        inputProps={{ maxLength: 40 }}
      />
      <TextField form={form} name="email" type="email" optional inputProps={{ maxLength: 254 }} />
      <CheckField
        form={form}
        name="isPrimary"
        disabled={isPrimary}
        hint={isPrimary ? 'Untuk menggantinya, tandai kontak lain sebagai kontak utama.' : undefined}
      />
      <CheckField form={form} name="isBilling" />
    </RecordFormView>
  );
}
