'use client';

import { useEffect, useState } from 'react';
import { formatWhatsappDisplay } from '@colonyhub/content/business';
import type { KolDuplicate } from '@colonyhub/db';
import { optionsOf, readBusiness, RecordFormView, TextAreaField, TextField, useRecordForm } from '../shared';
import { PLATFORM_LABELS } from './labels';
import { accountName } from './parts';
import {
  ACCOUNT_FIELDS,
  accountRows,
  accountsOf,
  nichesOf,
  RATE_FIELDS,
  rateRows,
  ratesOf,
  showAccount,
  showRate,
} from './rows';
import { RowsField } from './RowsField';
import type { KolRecordView, KolView } from './types';

type Values = {
  name: string;
  platforms: string[];
  niches: string;
  city: string;
  whatsappDigits: string;
  email: string;
  rates: string[];
  notes: string;
};

const valuesOf = (kol: KolRecordView): Values => ({
  name: kol.name,
  platforms: accountRows(kol.platforms),
  niches: kol.niches.join(', '),
  city: kol.city ?? '',
  whatsappDigits: kol.whatsappDigits ? formatWhatsappDisplay(kol.whatsappDigits) : '',
  email: kol.email ?? '',
  rates: rateRows(kol.rates ?? []),
  notes: kol.notes ?? '',
});

/** What the server gets. Without `finance:view` the rates are left out, and it keeps the stored ones. */
export const kolBody = ({ platforms, niches, rates, ...values }: Values, canSeeMoney: boolean) => ({
  ...values,
  platforms: accountsOf(platforms),
  niches: nichesOf(niches),
  ...(canSeeMoney && { rates: ratesOf(rates) }),
});

const TYPING_MS = 500;

/** Other creators that have one of these accounts already. */
function useDuplicates(rows: string[], exceptId: string | undefined): KolDuplicate[] {
  const [found, setFound] = useState<KolDuplicate[]>([]);
  const accounts = JSON.stringify(
    accountsOf(rows).flatMap(({ platform, handle }) => (handle?.trim() ? [{ platform, handle }] : [])),
  );
  useEffect(() => {
    if (accounts === '[]') return setFound([]);
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const answer = await readBusiness<KolDuplicate[]>('/api/business/kols/duplicates', {
        body: { accounts: JSON.parse(accounts), exceptId },
        signal: controller.signal,
      });
      // It is only a warning, so a failure to ask is no reason to bother anyone.
      if (!controller.signal.aborted) setFound(answer.ok ? answer.value : []);
    }, TYPING_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [accounts, exceptId]);
  return found;
}

/** With `kol` it changes that one, without it adds one. */
export function KolForm({
  kol,
  today,
  canSeeMoney,
  onSaved,
  onCancel,
}: {
  kol?: KolRecordView;
  today: string;
  canSeeMoney: boolean;
  onSaved: (kol: { id: string }) => void;
  onCancel: () => void;
}) {
  const url = '/api/business/kols';
  const form = useRecordForm<Values, { id: string }>({
    fields: {
      name: { label: 'Nama' },
      platforms: { label: 'Akun', show: showAccount },
      niches: { label: 'Niche' },
      city: { label: 'Kota' },
      whatsappDigits: { label: 'Nomor WhatsApp' },
      email: { label: 'Email' },
      rates: { label: 'Tarif', show: showRate },
      notes: { label: 'Catatan' },
    },
    values: kol
      ? valuesOf(kol)
      : { name: '', platforms: [], niches: '', city: '', whatsappDigits: '', email: '', rates: [], notes: '' },
    revision: kol?.revision,
    url: kol ? `${url}/${kol.id}` : url,
    toBody: (values) => kolBody(values, canSeeMoney),
    latest: {
      url: `${url}/${kol?.id}`,
      read: (detail: KolView) => ({ values: valuesOf(detail.kol), revision: detail.kol.revision }),
    },
    onSaved,
  });
  const duplicates = useDuplicates(form.values.platforms, kol?.id);

  return (
    <RecordFormView form={form} label={kol ? 'Ubah kreator' : 'Tambah kreator'} submitLabel="Simpan kreator" onCancel={onCancel}>
      <TextField form={form} name="name" autoFocus inputProps={{ maxLength: 160 }} />
      <RowsField
        name="platforms"
        legend="Akun media sosial"
        rowLabel="akun"
        hint="Jumlah pengikut berubah terus, jadi catat juga tanggal Anda melihatnya."
        max={20}
        columns={[
          { name: ACCOUNT_FIELDS[0], label: 'Platform', options: optionsOf(PLATFORM_LABELS) },
          {
            name: ACCOUNT_FIELDS[1],
            label: 'Nama akun atau tautan',
            input: { maxLength: 500, placeholder: '@nama', autoCapitalize: 'none', spellCheck: false },
          },
          { name: ACCOUNT_FIELDS[2], label: 'Pengikut', input: { inputMode: 'numeric', maxLength: 20 } },
          { name: ACCOUNT_FIELDS[3], label: 'Dicatat tanggal', input: { type: 'date', max: today } },
        ]}
        rows={form.values.platforms}
        issues={form.issues}
        newRow={['instagram', '', '', today]}
        onChange={(rows) => form.set('platforms', rows)}
      />
      <div role="status" className="cc-matches">
        {duplicates.length > 0 ? (
          <div className="cc-alert">
            <p>Akun ini sudah tercatat. Anda tetap bisa menyimpannya.</p>
            <ul>
              {duplicates.map((other) => (
                <li key={`${other.id} ${other.platform} ${other.handle}`}>
                  <span>
                    {accountName(other)} milik <strong>{other.name}</strong>
                    {other.status === 'arsip' ? ' (diarsipkan)' : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <div className="cc-form-pair">
        <TextField form={form} name="niches" optional hint="Pisahkan dengan koma." />
        <TextField form={form} name="city" optional inputProps={{ maxLength: 100 }} />
      </div>
      <TextField
        form={form}
        name="whatsappDigits"
        type="tel"
        optional
        hint="Nomor luar negeri diawali tanda +."
        inputProps={{ maxLength: 40 }}
      />
      <TextField form={form} name="email" type="email" optional inputProps={{ maxLength: 254 }} />
      {canSeeMoney ? (
        <RowsField
          name="rates"
          legend="Tarif"
          rowLabel="tarif"
          max={30}
          columns={[
            { name: RATE_FIELDS[0], label: 'Untuk apa', input: { maxLength: 100, placeholder: '1 Reels' } },
            { name: RATE_FIELDS[1], label: 'Tarif (Rp)', input: { inputMode: 'numeric', maxLength: 20 } },
            { name: RATE_FIELDS[2], label: 'Berlaku sejak', input: { type: 'date' } },
          ]}
          rows={form.values.rates}
          issues={form.issues}
          newRow={['', '', today]}
          onChange={(rows) => form.set('rates', rows)}
        />
      ) : null}
      <TextAreaField form={form} name="notes" optional rows={4} />
    </RecordFormView>
  );
}
