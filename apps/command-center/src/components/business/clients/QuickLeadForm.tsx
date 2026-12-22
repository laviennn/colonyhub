'use client';

import { useEffect, useState } from 'react';
import { parseContact, shiftDate, todayJakarta } from '@colonyhub/content/business';
import {
  ChoiceField,
  labelOf,
  optionsOf,
  readBusiness,
  RecordFormView,
  SOURCE_LABELS,
  TextField,
  UNIT_LABELS,
  useRecordForm,
  type Fields,
} from '../shared';
import { ContactForm } from './ContactForm';
import type { ClientView, LeadItem } from './types';

type Values = {
  clientName: string;
  contact: string;
  source: string;
  units: string[];
  need: string;
  nextActionOn: string;
};

const FIELDS: Fields<Values> = {
  clientName: { label: 'Nama' },
  contact: { label: 'WhatsApp atau email' },
  source: { label: 'Tahu colonyhub dari mana', show: labelOf(SOURCE_LABELS) },
  units: { label: 'Unit yang diminati', show: labelOf(UNIT_LABELS) },
  need: { label: 'Kebutuhan singkat' },
  nextActionOn: { label: 'Tanggal tindak lanjut' },
};

type Match = { clientId: string; clientName: string; reason: 'email' | 'whatsapp' | 'nama' };

const REASONS: Record<Match['reason'], string> = {
  email: 'email sama',
  whatsapp: 'nomor WhatsApp sama',
  nama: 'nama mirip',
};

const TYPING_MS = 500;

/** Looks for clients with the same contact or name, once the contact is complete. */
function useMatches(contact: string, name: string): { matches: Match[]; failed: boolean } {
  const [result, setResult] = useState<{ matches: Match[]; failed: boolean }>({ matches: [], failed: false });
  useEffect(() => {
    if (!parseContact(contact)) return setResult({ matches: [], failed: false });
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const answer = await readBusiness<Match[]>('/api/business/clients/duplicates', {
        body: { contact, name },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setResult(answer.ok ? { matches: answer.value, failed: false } : { matches: [], failed: true });
    }, TYPING_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [contact, name]);
  return result;
}

/** Whether that client has this number or email already. When that cannot be read, it counts as new. */
async function isNewContact(clientId: string, typed: string): Promise<boolean> {
  const contact = parseContact(typed);
  if (!contact) return false;
  const answer = await readBusiness<ClientView>(`/api/business/clients/${clientId}`);
  if (!answer.ok) return true;
  return !answer.value.contacts.some((known) =>
    'email' in contact
      ? known.email?.toLowerCase() === contact.email
      : known.whatsappDigits === contact.whatsappDigits,
  );
}

/** Six fields on one screen, to write someone down while the conversation is still open. */
export function QuickLeadForm({ onDone, onCancel }: { onDone: (notice: string) => void; onCancel: () => void }) {
  const [chosen, setChosen] = useState<Match | null>(null);
  const [offer, setOffer] = useState<{ client: Match; name: string; contact: string } | null>(null);
  const form = useRecordForm<Values, LeadItem>({
    fields: FIELDS,
    values: {
      clientName: '',
      contact: '',
      source: '',
      units: [],
      need: '',
      nextActionOn: shiftDate(todayJakarta(), { days: 1 }),
    },
    url: '/api/business/leads',
    toBody: (values) => ({ ...values, source: values.source || undefined, clientId: chosen?.clientId }),
    onSaved: async () => {
      const { clientName, contact } = form.values;
      // A lead for a known client does not store what was typed as the contact, so nothing gets lost here.
      if (chosen && (await isNewContact(chosen.clientId, contact))) {
        return setOffer({ client: chosen, name: clientName, contact });
      }
      onDone(`Prospek ${chosen?.clientName ?? clientName} tersimpan.`);
    },
  });
  const { matches, failed } = useMatches(form.values.contact, form.values.clientName);

  if (offer) {
    const { client, name, contact } = offer;
    const isEmail = 'email' in (parseContact(contact) ?? {});
    return (
      <div className="cc-stack">
        <p role="status" className="cc-alert cc-alert--ok">
          Prospek {client.clientName} tersimpan.
        </p>
        <p>
          {isEmail ? 'Email' : 'Nomor'} ini belum ada di kontak {client.clientName}. Simpan juga sebagai kontak?
        </p>
        <ContactForm
          clientId={client.clientId}
          draft={{ name, ...(isEmail ? { email: contact.trim() } : { whatsappDigits: contact.trim() }) }}
          onSaved={() => onDone(`Prospek dan kontak baru ${client.clientName} tersimpan.`)}
          onCancel={() => onDone(`Prospek ${client.clientName} tersimpan.`)}
          cancelLabel="Lewati"
        />
      </div>
    );
  }

  return (
    <RecordFormView form={form} label="Catat prospek" submitLabel="Simpan prospek" onCancel={onCancel}>
      <TextField
        form={form}
        name="clientName"
        autoFocus
        inputProps={{ maxLength: 160, placeholder: 'Nama orang atau perusahaan' }}
      />
      <TextField form={form} name="contact" inputProps={{ maxLength: 254, autoCapitalize: 'none', spellCheck: false }} />
      <div role="status" className="cc-matches">
        {chosen ? (
          <div className="cc-alert">
            <p>
              Prospek ini akan ditambahkan ke <strong>{chosen.clientName}</strong>.
            </p>
            <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={() => setChosen(null)}>
              Jadikan klien baru
            </button>
          </div>
        ) : matches.length > 0 ? (
          <div className="cc-alert">
            <p>Mungkin sudah tercatat. Anda tetap bisa menyimpannya sebagai prospek baru.</p>
            <ul>
              {matches.map((match) => (
                <li key={match.clientId}>
                  <span>
                    <strong>{match.clientName}</strong> ({REASONS[match.reason]})
                  </span>
                  <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={() => setChosen(match)}>
                    Tambahkan ke klien ini<span className="cc-sr"> ({match.clientName})</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : failed ? (
          <p className="cc-ss-muted">Belum bisa diperiksa apakah kontak ini sudah tercatat. Prospek tetap bisa disimpan.</p>
        ) : null}
      </div>
      <ChoiceField form={form} name="source" options={optionsOf(SOURCE_LABELS)} />
      <ChoiceField form={form} name="units" optional options={optionsOf(UNIT_LABELS)} />
      <TextField form={form} name="need" inputProps={{ maxLength: 200, placeholder: 'Contoh: website dan SEO' }} />
      <TextField form={form} name="nextActionOn" type="date" />
    </RecordFormView>
  );
}
