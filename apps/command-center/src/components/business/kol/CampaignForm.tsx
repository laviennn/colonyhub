'use client';

import { useState } from 'react';
import { ClientPicker, type PickedClient } from '../proposals/ClientPicker';
import {
  ChoiceField,
  formatDate,
  labelOf,
  optionsOf,
  RecordFormView,
  rupiahText,
  rupiahValue,
  SelectField,
  TextAreaField,
  TextField,
  useReading,
  useRecordForm,
  type ListData,
} from '../shared';
import { CAMPAIGN_STATUS_LABELS, FUND_LABELS } from './labels';
import type { CampaignView } from './types';

const API = '/api/business/kol-campaigns';

type Values = {
  clientId: string;
  projectId: string;
  name: string;
  brief: string;
  startsOn: string;
  endsOn: string;
  budget: string;
  fund: string;
  status: string;
};

const valuesOf = (campaign: CampaignView['campaign']): Values => ({
  clientId: campaign.clientId,
  projectId: campaign.projectId ?? '',
  name: campaign.name,
  brief: campaign.brief,
  startsOn: campaign.startsOn ?? '',
  endsOn: campaign.endsOn ?? '',
  budget: rupiahText(campaign.budget ?? null),
  fund: campaign.fund,
  status: campaign.status,
});

/** With `stored` it changes that campaign, without it adds one. */
export function CampaignForm({
  stored,
  canSeeMoney,
  onSaved,
  onCancel,
}: {
  stored?: Pick<CampaignView, 'campaign' | 'clientName' | 'projectName'>;
  canSeeMoney: boolean;
  onSaved: (campaign: { id: string }) => void;
  onCancel: () => void;
}) {
  const campaign = stored?.campaign;
  const [client, setClient] = useState<PickedClient | null>(
    stored ? { id: stored.campaign.clientId, name: stored.clientName } : null,
  );
  const projects = useReading<ListData<{ id: string; name: string }>>(client ? `${API}/projects` : null, { clientId: client?.id ?? '' });
  const options = (projects.data?.items ?? []).map(({ id, name }) => [id, name] as const);
  // The stored choice stays in the list while the others are on their way.
  if (campaign?.projectId && stored?.projectName && !options.some(([id]) => id === campaign.projectId)) {
    options.unshift([campaign.projectId, stored.projectName]);
  }

  const form = useRecordForm<Values, { id: string }>({
    fields: {
      clientId: { label: 'Client' },
      projectId: { label: 'Project', show: labelOf(Object.fromEntries(options)) },
      name: { label: 'Campaign name' },
      brief: { label: 'Brief' },
      startsOn: { label: 'Starts', show: formatDate },
      endsOn: { label: 'Ends', show: formatDate },
      budget: { label: 'Fee budget (Rp)' },
      fund: { label: 'Fee paid from', show: labelOf(FUND_LABELS) },
      status: { label: 'Status', show: labelOf(CAMPAIGN_STATUS_LABELS) },
    },
    values: campaign
      ? valuesOf(campaign)
      : {
          clientId: '',
          projectId: '',
          name: '',
          brief: '',
          startsOn: '',
          endsOn: '',
          budget: '',
          fund: 'titipan',
          status: 'rencana',
        },
    revision: campaign?.revision,
    url: campaign ? `${API}/${campaign.id}` : API,
    toBody: ({ budget, ...values }) => ({ ...values, ...(canSeeMoney && { budget: rupiahValue(budget) }) }),
    latest: {
      url: `${API}/${campaign?.id}`,
      read: (detail: CampaignView) => ({ values: valuesOf(detail.campaign), revision: detail.campaign.revision }),
    },
    onSaved,
  });

  return (
    <RecordFormView
      form={form}
      label={campaign ? 'Edit campaign' : 'Add campaign'}
      submitLabel="Save campaign"
      onCancel={onCancel}
    >
      {campaign ? null : (
        <ClientPicker
          url={`${API}/clients`}
          value={client}
          error={form.issues.clientId && 'Choose the client.'}
          onChange={(picked) => {
            setClient(picked);
            form.set('clientId', picked?.id ?? '');
            form.set('projectId', '');
          }}
        />
      )}
      <TextField form={form} name="name" autoFocus={Boolean(campaign)} inputProps={{ maxLength: 200 }} />
      <SelectField form={form} name="status" options={optionsOf(CAMPAIGN_STATUS_LABELS)} />
      <ChoiceField
        form={form}
        name="fund"
        options={optionsOf(FUND_LABELS)}
        hint="Client funds are client money for paying creators, so they do not count as a colonyhub expense."
      />
      {canSeeMoney ? <TextField form={form} name="budget" optional inputProps={{ inputMode: 'numeric', maxLength: 20 }} /> : null}
      <div className="cc-form-pair">
        <TextField form={form} name="startsOn" type="date" optional />
        <TextField form={form} name="endsOn" type="date" optional />
      </div>
      <SelectField form={form} name="projectId" optional empty="No project" options={options} />
      <TextAreaField form={form} name="brief" optional rows={5} />
    </RecordFormView>
  );
}
