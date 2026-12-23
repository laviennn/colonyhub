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
      clientId: { label: 'Klien' },
      projectId: { label: 'Proyek', show: labelOf(Object.fromEntries(options)) },
      name: { label: 'Nama kampanye' },
      brief: { label: 'Brief' },
      startsOn: { label: 'Mulai', show: formatDate },
      endsOn: { label: 'Selesai', show: formatDate },
      budget: { label: 'Budget honor (Rp)' },
      fund: { label: 'Sumber dana honor', show: labelOf(FUND_LABELS) },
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
      label={campaign ? 'Ubah kampanye' : 'Tambah kampanye'}
      submitLabel="Simpan kampanye"
      onCancel={onCancel}
    >
      {campaign ? null : (
        <ClientPicker
          url={`${API}/clients`}
          value={client}
          error={form.issues.clientId && 'Pilih kliennya.'}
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
        hint="Dana titipan adalah uang klien untuk membayar kreator, jadi tidak dihitung sebagai pengeluaran colonyhub."
      />
      {canSeeMoney ? <TextField form={form} name="budget" optional inputProps={{ inputMode: 'numeric', maxLength: 20 }} /> : null}
      <div className="cc-form-pair">
        <TextField form={form} name="startsOn" type="date" optional />
        <TextField form={form} name="endsOn" type="date" optional />
      </div>
      <SelectField form={form} name="projectId" optional empty="Tanpa proyek" options={options} />
      <TextAreaField form={form} name="brief" optional rows={5} />
    </RecordFormView>
  );
}
