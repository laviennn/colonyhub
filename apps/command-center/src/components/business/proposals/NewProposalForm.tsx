'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ClientView } from '../clients/types';
import {
  ChoiceField,
  LeaveGuard,
  LOCALE_LABELS,
  optionsOf,
  RecordFormView,
  refusal,
  RefusalAlert,
  SelectField,
  TextField,
  useReading,
  useRecordForm,
} from '../shared';
import { ClientPicker, type PickedClient } from './ClientPicker';
import { toInput, valuesOf } from './draft-form';
import { MODEL_LABELS } from './labels';

type Values = { clientId: string; leadId: string; title: string; model: string; locale: string };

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
    headings: [],
    scope: [],
    exclusions: [],
    lines: [],
    milestones: [],
    installments: [],
    monthly: null,
    assumptions: '',
  },
});

/** Asks for the basis of a proposal and stores it as a draft. The scope starts empty. */
export function NewProposalForm({
  client: initialClient,
  lead,
  canSeeClients,
}: {
  client: PickedClient | null;
  /** The lead it was started from. */
  lead: { id: string; title: string } | null;
  canSeeClients: boolean;
}) {
  const router = useRouter();
  const [client, setClient] = useState(initialClient);
  const [isSaved, setIsSaved] = useState(false);
  const [initial] = useState<Values>(() => ({
    clientId: initialClient?.id ?? '',
    leadId: lead?.id ?? '',
    title: lead?.title ?? '',
    model: 'seed',
    locale: 'id',
  }));
  const details = useReading<ClientView>(canSeeClients && client ? `/api/business/clients/${client.id}` : null);

  const form = useRecordForm<Values, { id: string }>({
    fields: {
      clientId: { label: 'Client' },
      leadId: { label: 'Lead' },
      title: { label: 'Proposal title' },
      model: { label: 'Model' },
      locale: { label: 'Proposal language' },
    },
    values: initial,
    url: '/api/business/proposals',
    prepare: async ({ clientId, title }) => {
      const issues = {
        ...(clientId ? {} : { clientId: 'Choose the client first.' }),
        ...(title.trim() ? {} : { title: 'Required.' }),
      };
      if (Object.keys(issues).length > 0) return refusal('incomplete', 'Check the marked fields again.', { issues });
      return null;
    },
    toBody: ({ clientId, ...basis }) => toInput({ ...EMPTY_DRAFT, ...basis }, clientId),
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
          <ChoiceField form={form} name="model" options={optionsOf(MODEL_LABELS)} />
          <ChoiceField form={form} name="locale" options={optionsOf(LOCALE_LABELS)} />
          {clientLocale && clientLocale !== values.locale ? (
            <p className="cc-ss-muted">Document language of this client: {LOCALE_LABELS[clientLocale]}.</p>
          ) : null}
          <p className="cc-ss-muted">
            You write the scope and the prices in the next step.
          </p>
        </RecordFormView>
      </div>
      <LeaveGuard when={!isSaved && JSON.stringify(values) !== JSON.stringify(initial)} />
    </>
  );
}
