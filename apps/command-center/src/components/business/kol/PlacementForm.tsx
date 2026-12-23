'use client';

import { canMovePlacement, PLACEMENT_STATUSES, type PlacementStatus } from '@colonyhub/content/business';
import {
  formatDate,
  labelOf,
  RecordFormView,
  rupiahText,
  rupiahValue,
  SelectField,
  TextField,
  useReading,
  useRecordForm,
  type ListData,
} from '../shared';
import { PLACEMENT_STATUS_LABELS } from './labels';
import { RESULT_FIELDS, resultRows, resultsOf, showResult } from './rows';
import { RowsField } from './RowsField';
import type { CampaignView, KolItem, PlacementView } from './types';

const API = '/api/business/kol-placements';

type Values = {
  kolId: string;
  deliverable: string;
  agreedFee: string;
  status: string;
  dueOn: string;
  postUrl: string;
  results: string[];
};

const valuesOf = (placement: PlacementView): Values => ({
  kolId: placement.kolId,
  deliverable: placement.deliverable,
  agreedFee: rupiahText(placement.agreedFee ?? null),
  status: placement.status,
  dueOn: placement.dueOn ?? '',
  postUrl: placement.postUrl ?? '',
  results: resultRows(placement.results),
});

/** Paying has a button of its own. New work can start at any other step, when it was agreed on before. */
function statusesFrom(stored: PlacementStatus | undefined): PlacementStatus[] {
  if (!stored) return ['ditawarkan', 'disepakati', 'tayang'];
  return PLACEMENT_STATUSES.filter((status) => status === stored || (status !== 'dibayar' && canMovePlacement(stored, status)));
}

/** With `placement` it changes that one, without it adds one to the campaign. */
export function PlacementForm({
  campaignId,
  placement,
  today,
  canSeeMoney,
  onSaved,
  onCancel,
}: {
  campaignId: string;
  placement?: PlacementView;
  today: string;
  canSeeMoney: boolean;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const canPick = !placement || placement.status === 'ditawarkan';
  const kols = useReading<ListData<KolItem>>(canPick ? '/api/business/kols' : null, { status: 'aktif' });
  const options = (kols.data?.items ?? []).map(({ id, name }) => [id, name] as const);
  if (placement && !options.some(([id]) => id === placement.kolId)) options.unshift([placement.kolId, placement.kolName]);
  const isPaid = placement?.status === 'dibayar';

  const form = useRecordForm<Values, unknown>({
    fields: {
      kolId: { label: 'Creator', show: labelOf(Object.fromEntries(options)) },
      deliverable: { label: 'What they do' },
      agreedFee: { label: 'Fee (Rp)' },
      status: { label: 'Status', show: labelOf(PLACEMENT_STATUS_LABELS) },
      dueOn: { label: 'Publish by', show: formatDate },
      postUrl: { label: 'Link to the published content' },
      results: { label: 'Results', show: showResult },
    },
    values: placement
      ? valuesOf(placement)
      : { kolId: '', deliverable: '', agreedFee: '', status: 'ditawarkan', dueOn: '', postUrl: '', results: [] },
    revision: placement?.revision,
    url: placement ? `${API}/${placement.id}` : API,
    toBody: ({ agreedFee, results, ...values }) => ({
      ...values,
      campaignId,
      results: resultsOf(results),
      ...(canSeeMoney && { agreedFee: rupiahValue(agreedFee) }),
    }),
    latest: {
      url: `/api/business/kol-campaigns/${campaignId}`,
      read: (detail: CampaignView) => {
        const latest = detail.placements.items.find(({ id }) => id === placement?.id);
        return latest ? { values: valuesOf(latest), revision: latest.revision } : null;
      },
    },
    onSaved,
  });

  return (
    <RecordFormView
      form={form}
      label={placement ? 'Edit collaboration' : 'Add collaboration'}
      submitLabel="Save collaboration"
      onCancel={onCancel}
    >
      {isPaid ? (
        <p className="cc-alert">The fee has been paid, so the fee and status are fixed. Cancel its expense in Finance to change them.</p>
      ) : null}
      {canPick ? (
        <SelectField
          form={form}
          name="kolId"
          autoFocus
          empty={kols.loading ? 'Loading creators…' : 'Choose a creator'}
          options={options}
          hint={kols.error ? kols.error.message : undefined}
        />
      ) : null}
      <TextField
        form={form}
        name="deliverable"
        hint="For example 1 Reels and 2 Stories. Do not write the name of the creator here."
        inputProps={{ maxLength: 300 }}
      />
      {isPaid ? null : (
        <div className="cc-form-pair">
          <SelectField
            form={form}
            name="status"
            options={statusesFrom(placement?.status).map((status) => [status, PLACEMENT_STATUS_LABELS[status]] as const)}
          />
          {canSeeMoney ? (
            <TextField
              form={form}
              name="agreedFee"
              optional={form.values.status === 'ditawarkan'}
              inputProps={{ inputMode: 'numeric', maxLength: 20 }}
            />
          ) : null}
        </div>
      )}
      <TextField form={form} name="dueOn" type="date" optional />
      {placement ? (
        <>
          <TextField form={form} name="postUrl" type="url" optional inputProps={{ maxLength: 2048, placeholder: 'https://' }} />
          <RowsField
            name="results"
            legend="Results"
            rowLabel="result"
            hint="Every number needs a source, so that it can be checked. Do not write the name of the creator here."
            max={30}
            columns={[
              { name: RESULT_FIELDS[0], label: 'Metric', input: { maxLength: 100, placeholder: 'Reach' } },
              { name: RESULT_FIELDS[1], label: 'Value', input: { maxLength: 60, placeholder: '12,400' } },
              { name: RESULT_FIELDS[2], label: 'Source', input: { maxLength: 200, placeholder: 'Instagram Insights, screenshot' } },
              { name: RESULT_FIELDS[3], label: 'Recorded on', input: { type: 'date', max: today } },
            ]}
            rows={form.values.results}
            issues={form.issues}
            newRow={['', '', '', today]}
            onChange={(rows) => form.set('results', rows)}
          />
        </>
      ) : null}
    </RecordFormView>
  );
}
