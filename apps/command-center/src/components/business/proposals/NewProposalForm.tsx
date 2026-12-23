'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { MODEL_UNITS, type UnitSlug } from '@colonyhub/content/business';
import type { ClientView } from '../clients/types';
import {
  LeaveGuard,
  LOCALE_LABELS,
  labelOf,
  RecordFormView,
  refusal,
  RefusalAlert,
  SelectField,
  TextField,
  UNIT_LABELS,
  useReading,
  useRecordForm,
} from '../shared';
import { ClientPicker, type PickedClient } from './ClientPicker';
import { toInput, valuesOf } from './draft-form';
import { MODEL_LABELS } from './labels';
import { BasisFields } from './parts';
import { readPublished, rowsFrom } from './published';

type Values = { clientId: string; leadId: string; title: string; model: string; units: string[]; locale: string };

/** What a draft starts with. The prices and the rest are filled in afterwards, in the editor. */
const EMPTY_DRAFT = valuesOf({
  leadId: null,
  validUntil: null,
  draft: {
    title: '',
    model: 'seed',
    locale: 'id',
    units: [],
    summary: '',
    scope: [],
    exclusions: [],
    lines: [],
    milestones: [],
    installments: [],
    monthly: null,
    assumptions: '',
  },
});

/** Asks for the basis of a proposal and stores it as a draft with the scope that the site publishes. */
export function NewProposalForm({
  client: initialClient,
  lead,
  canSeeClients,
}: {
  client: PickedClient | null;
  /** The lead it was started from. */
  lead: { id: string; title: string; units: UnitSlug[] } | null;
  canSeeClients: boolean;
}) {
  const router = useRouter();
  const [client, setClient] = useState(initialClient);
  const [isSaved, setIsSaved] = useState(false);
  // Read once per choice: a retry then sends the same rows under the same ids.
  const rows = useRef<{ key: string; value: ReturnType<typeof rowsFrom> } | null>(null);
  const [initial] = useState<Values>(() => ({
    clientId: initialClient?.id ?? '',
    leadId: lead?.id ?? '',
    title: lead?.title ?? '',
    model: 'seed',
    units: lead?.units.length ? lead.units : [...MODEL_UNITS.seed],
    locale: 'id',
  }));
  const details = useReading<ClientView>(canSeeClients && client ? `/api/business/clients/${client.id}` : null);

  const form = useRecordForm<Values, { id: string }>({
    fields: {
      clientId: { label: 'Client' },
      leadId: { label: 'Lead' },
      title: { label: 'Proposal title' },
      model: { label: 'Model', show: labelOf(MODEL_LABELS) },
      units: { label: 'Units', show: labelOf(UNIT_LABELS) },
      locale: { label: 'Proposal language', show: labelOf(LOCALE_LABELS) },
    },
    values: initial,
    url: '/api/business/proposals',
    prepare: async ({ clientId, title, units, locale }) => {
      const issues = {
        ...(clientId ? {} : { clientId: 'Choose the client first.' }),
        ...(title.trim() ? {} : { title: 'Required.' }),
      };
      if (Object.keys(issues).length > 0) return refusal('incomplete', 'Check the marked fields again.', { issues });
      const key = JSON.stringify([units, locale]);
      if (rows.current?.key === key) return null;
      const published = await readPublished(units, locale);
      if (!published.ok) return published;
      rows.current = { key, value: rowsFrom(published.value) };
      return null;
    },
    toBody: ({ clientId, ...basis }) => toInput({ ...EMPTY_DRAFT, ...basis, ...rows.current!.value }, clientId),
    onSaved: ({ id }) => {
      setIsSaved(true);
      router.push(`/proposals/${id}`);
      // Busy until the other page is there: another click would store a second draft.
      return new Promise<void>(() => {});
    },
  });
  const { values } = form;
  // Until the leads of the client are there, the one it was started from, when it is of this client.
  const known = lead && client?.id === initialClient?.id ? [lead] : [];
  const leads = (details.data?.leads ?? known).map(({ id, title }) => [id, title] as const);
  const clientLocale = details.data?.client.locale;

  return (
    <>
      <div className="cc-page-head cc-client-head">
        <div>
          <Link href="/proposals" className="cc-text-link">
            All proposals
          </Link>
          <h1>Create proposal</h1>
        </div>
      </div>
      <div className="cc-card cc-page-form">
        <RecordFormView
          form={form}
          label="Create proposal"
          submitLabel="Create draft"
          busyLabel={isSaved ? 'Opening proposal…' : undefined}
        >
          <ClientPicker
            value={client}
            error={form.issues.clientId}
            onChange={(next) => {
              setClient(next);
              form.set('clientId', next?.id ?? '');
              // A lead belongs to one client.
              form.set('leadId', '');
            }}
          />
          {canSeeClients && client ? (
            details.error ? (
              <RefusalAlert refusal={details.error} onRetry={details.reload} />
            ) : (
              <SelectField
                form={form}
                name="leadId"
                optional
                empty={leads.length === 0 && !details.loading ? 'This client has no leads yet' : 'No lead'}
                options={leads}
                hint="This lead moves to the Proposal stage when the proposal is sent."
              />
            )
          ) : null}
          <TextField form={form} name="title" inputProps={{ maxLength: 200 }} />
          <BasisFields
            value={values}
            onChange={({ model, units, locale }) => {
              form.set('model', model);
              form.set('units', units);
              form.set('locale', locale);
            }}
          />
          {clientLocale && clientLocale !== values.locale ? (
            <p className="cc-ss-muted">Document language of this client: {LOCALE_LABELS[clientLocale]}.</p>
          ) : null}
          <p className="cc-ss-muted">
            The scope is filled in from the colonyhub service pages for the chosen units. You can still change all of it.
          </p>
        </RecordFormView>
      </div>
      <LeaveGuard when={!isSaved && JSON.stringify(values) !== JSON.stringify(initial)} />
    </>
  );
}
