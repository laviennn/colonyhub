'use client';

import { useEffect, useState } from 'react';
import { bankAccountChanges, businessProfileInputSchema, type BusinessProfile } from '@colonyhub/content/business';
import { RecordFormView, TextAreaField, TextField, useRecordForm } from '../shared';
import { accountLabel, accountsToText, textToAccounts } from './bank-accounts';
import { BankAccountsCheck } from './BankAccountsCheck';
import { BankAccountsField } from './BankAccountsField';

/** The fields have the names the server uses in its messages. */
type Values = {
  legalName: string;
  address: string;
  email: string;
  phone: string;
  taxId: string;
  bankAccounts: string[];
  'documentFooter.id': string;
  'documentFooter.en': string;
};

const valuesOf = (profile: BusinessProfile | null): Values => ({
  legalName: profile?.legalName ?? '',
  address: profile?.address ?? '',
  email: profile?.email ?? '',
  phone: profile?.phone ?? '',
  taxId: profile?.taxId ?? '',
  bankAccounts: accountsToText(profile?.bankAccounts ?? []),
  'documentFooter.id': profile?.documentFooter.id ?? '',
  'documentFooter.en': profile?.documentFooter.en ?? '',
});

const toInput = ({ bankAccounts, 'documentFooter.id': id, 'documentFooter.en': en, ...values }: Values) => ({
  ...values,
  bankAccounts: textToAccounts(bankAccounts),
  documentFooter: { id, en },
});

const PROFILE_URL = '/api/business/profile';

export function BusinessProfileForm({
  profile,
  onSaved,
  onCancel,
}: {
  profile: BusinessProfile | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [isChecking, setIsChecking] = useState(false);
  const form = useRecordForm<Values, BusinessProfile>({
    fields: {
      legalName: { label: 'Nama legal' },
      address: { label: 'Alamat' },
      email: { label: 'Email' },
      phone: { label: 'Telepon' },
      taxId: { label: 'NPWP' },
      bankAccounts: { label: 'Rekening', show: (text) => accountLabel(textToAccounts([text])[0]!) },
      'documentFooter.id': { label: 'Catatan kaki dokumen, Indonesia' },
      'documentFooter.en': { label: 'Catatan kaki dokumen, Inggris' },
    },
    values: valuesOf(profile),
    // There is one profile, so the first save is a change of revision 0.
    revision: profile?.revision ?? 0,
    url: PROFILE_URL,
    toBody: toInput,
    // Said only by the button below the list of changes. Without it the server refuses other accounts.
    extra: isChecking ? { confirmBankChange: true } : undefined,
    latest: {
      url: PROFILE_URL,
      read: (latest: BusinessProfile | null) => latest && { values: valuesOf(latest), revision: latest.revision },
    },
    onSaved,
  });

  // A refusal is shown in the form, next to the field it is about.
  const { failures } = form;
  useEffect(() => {
    if (failures > 0) setIsChecking(false);
  }, [failures]);

  // Checked as the server will store it. An input it will refuse goes there at once, to be told why.
  const parsed = businessProfileInputSchema.safeParse(toInput(form.values));
  const changes = parsed.success
    ? bankAccountChanges(textToAccounts(form.stored.bankAccounts), parsed.data.bankAccounts)
    : [];
  if (isChecking) {
    return (
      <BankAccountsCheck
        changes={changes}
        busy={form.busy}
        onConfirm={form.submit}
        onBack={() => setIsChecking(false)}
      />
    );
  }

  const submit = async () => (changes.length > 0 ? setIsChecking(true) : form.submit());
  return (
    <RecordFormView
      form={{ ...form, submit }}
      label="Profil bisnis"
      submitLabel="Simpan profil"
      onCancel={onCancel}
    >
      <TextField form={form} name="legalName" autoFocus inputProps={{ maxLength: 160 }} />
      <TextAreaField form={form} name="address" />
      <TextField form={form} name="email" type="email" />
      <TextField form={form} name="phone" type="tel" inputProps={{ maxLength: 40 }} />
      <TextField form={form} name="taxId" optional inputProps={{ maxLength: 40 }} />
      <BankAccountsField
        texts={form.values.bankAccounts}
        issues={form.issues}
        onChange={(texts) => form.set('bankAccounts', texts)}
      />
      <TextAreaField form={form} name="documentFooter.id" optional />
      <TextAreaField form={form} name="documentFooter.en" optional />
    </RecordFormView>
  );
}
