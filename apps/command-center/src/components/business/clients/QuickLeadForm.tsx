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
import type { ClientView, SavedLead } from './types';

type Values = {
  clientName: string;
  contact: string;
  source: string;
  units: string[];
  need: string;
  nextActionOn: string;
};

const FIELDS: Fields<Values> = {
  clientName: { label: 'Name' },
  contact: { label: 'WhatsApp or email' },
  source: { label: 'How they found colonyhub', show: labelOf(SOURCE_LABELS) },
  units: { label: 'Units of interest', show: labelOf(UNIT_LABELS) },
  need: { label: 'What they need, in short' },
  nextActionOn: { label: 'Follow-up date' },
};

type Match = { clientId: string; clientName: string; reason: 'email' | 'whatsapp' | 'nama' };

const REASONS: Record<Match['reason'], string> = {
  email: 'same email',
  whatsapp: 'same WhatsApp number',
  nama: 'similar name',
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
  const form = useRecordForm<Values, SavedLead>({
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
    onSaved: async (_lead, { clientName, contact }) => {
      // A lead for a known client does not store what was typed as the contact, so nothing gets lost here.
      if (chosen && (await isNewContact(chosen.clientId, contact))) {
        return setOffer({ client: chosen, name: clientName, contact });
      }
      onDone(`Lead ${chosen?.clientName ?? clientName} saved.`);
    },
  });
  const { matches, failed } = useMatches(form.values.contact, form.values.clientName);

  if (offer) {
    const { client, name, contact } = offer;
    const isEmail = 'email' in (parseContact(contact) ?? {});
    return (
      <div className="cc-stack">
        <p role="status" className="cc-alert cc-alert--ok">
          Lead {client.clientName} saved.
        </p>
        <p>
          This {isEmail ? 'email address' : 'number'} is not in the contacts of {client.clientName} yet. Save it as a contact too?
        </p>
        <ContactForm
          clientId={client.clientId}
          draft={{ name, ...(isEmail ? { email: contact.trim() } : { whatsappDigits: contact.trim() }) }}
          onSaved={() => onDone(`Lead and new contact ${client.clientName} saved.`)}
          onCancel={() => onDone(`Lead ${client.clientName} saved.`)}
          cancelLabel="Skip"
        />
      </div>
    );
  }

  return (
    <RecordFormView form={form} label="Add lead" submitLabel="Save lead" onCancel={onCancel}>
      <TextField
        form={form}
        name="clientName"
        autoFocus
        inputProps={{ maxLength: 160, placeholder: 'Name of person or company' }}
      />
      <TextField form={form} name="contact" inputProps={{ maxLength: 254, autoCapitalize: 'none', spellCheck: false }} />
      <div role="status" className="cc-matches">
        {chosen ? (
          <div className="cc-alert">
            <p>
              This lead will be added to <strong>{chosen.clientName}</strong>.
            </p>
            <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={() => setChosen(null)}>
              Make it a new client
            </button>
          </div>
        ) : matches.length > 0 ? (
          <div className="cc-alert">
            <p>This may already be recorded. You can still save it as a new lead.</p>
            <ul>
              {matches.map((match) => (
                <li key={match.clientId}>
                  <span>
                    <strong>{match.clientName}</strong> ({REASONS[match.reason]})
                  </span>
                  <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={() => setChosen(match)}>
                    Add to this client<span className="cc-sr"> ({match.clientName})</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : failed ? (
          <p className="cc-ss-muted">It was not possible to check whether this contact is already recorded. You can still save the lead.</p>
        ) : null}
      </div>
      <ChoiceField form={form} name="source" options={optionsOf(SOURCE_LABELS)} />
      <ChoiceField form={form} name="units" optional options={optionsOf(UNIT_LABELS)} />
      <TextField form={form} name="need" inputProps={{ maxLength: 200, placeholder: 'For example: website and SEO' }} />
      <TextField form={form} name="nextActionOn" type="date" />
    </RecordFormView>
  );
}
