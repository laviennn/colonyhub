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
      kolId: { label: 'Kreator', show: labelOf(Object.fromEntries(options)) },
      deliverable: { label: 'Yang dikerjakan' },
      agreedFee: { label: 'Honor (Rp)' },
      status: { label: 'Status', show: labelOf(PLACEMENT_STATUS_LABELS) },
      dueOn: { label: 'Tayang paling lambat', show: formatDate },
      postUrl: { label: 'Tautan konten yang tayang' },
      results: { label: 'Hasil', show: showResult },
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
      label={placement ? 'Ubah kerja sama' : 'Tambah kerja sama'}
      submitLabel="Simpan kerja sama"
      onCancel={onCancel}
    >
      {isPaid ? (
        <p className="cc-alert">Honor sudah dibayar, jadi honor dan statusnya tetap. Batalkan pengeluarannya di Finance untuk mengubahnya.</p>
      ) : null}
      {canPick ? (
        <SelectField
          form={form}
          name="kolId"
          autoFocus
          empty={kols.loading ? 'Memuat kreator…' : 'Pilih kreator'}
          options={options}
          hint={kols.error ? kols.error.message : undefined}
        />
      ) : null}
      <TextField
        form={form}
        name="deliverable"
        hint="Misalnya 1 Reels dan 2 Story. Jangan menulis nama kreator di sini."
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
            legend="Hasil"
            rowLabel="hasil"
            hint="Setiap angka butuh sumber, supaya bisa diperiksa lagi. Jangan menulis nama kreator di sini."
            max={30}
            columns={[
              { name: RESULT_FIELDS[0], label: 'Metrik', input: { maxLength: 100, placeholder: 'Jangkauan' } },
              { name: RESULT_FIELDS[1], label: 'Nilai', input: { maxLength: 60, placeholder: '12.400' } },
              { name: RESULT_FIELDS[2], label: 'Sumber', input: { maxLength: 200, placeholder: 'Insight Instagram, tangkapan layar' } },
              { name: RESULT_FIELDS[3], label: 'Dicatat tanggal', input: { type: 'date', max: today } },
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
