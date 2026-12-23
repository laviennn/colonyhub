'use client';

import { useState } from 'react';
import type { PickedClient } from '../proposals/ClientPicker';
import { formatDate, RecordFormView, RefusalAlert, SelectField, TextField, useRecordForm } from '../shared';
import { LineRows } from './LineRows';
import { EMPTY_LINE, lineIssues, packLines, readLines, toLines } from './lines';
import { FinanceClientPicker, localRefusal, MODEL_OPTIONS, useClientWork } from './parts';
import type { RetainerItem } from './types';

const URL = '/api/business/retainers';

type Values = {
  clientId: string;
  name: string;
  projectId: string;
  model: string;
  issueDay: string;
  dueInDays: string;
  startsOn: string;
  endsOn: string;
  lines: string[];
};

const valuesOf = (retainer: RetainerItem): Values => ({
  clientId: retainer.clientId,
  name: retainer.name,
  projectId: retainer.projectId ?? '',
  model: retainer.model ?? '',
  issueDay: String(retainer.issueDay),
  dueInDays: String(retainer.dueInDays),
  startsOn: retainer.startsOn ?? '',
  endsOn: retainer.endsOn ?? '',
  lines: packLines(retainer.linesJson),
});

const wholeIn = (text: string, from: number, to: number) => /^\d{1,3}$/.test(text.trim()) && Number(text) >= from && Number(text) <= to;

/** What is billed every month. A change counts from the next draft on. */
export function RetainerForm({
  retainer,
  onSaved,
  onCancel,
}: {
  retainer?: RetainerItem;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [client, setClient] = useState<PickedClient | null>(
    retainer ? { id: retainer.clientId, name: retainer.clientName } : null,
  );
  const project = retainer?.projectId ? { id: retainer.projectId, name: retainer.projectName ?? '' } : null;
  const work = useClientWork(client, { project });
  const isRunning = retainer?.status === 'aktif';
  const form = useRecordForm<Values, unknown>({
    fields: {
      clientId: { label: 'Klien' },
      name: { label: 'Nama retainer' },
      projectId: { label: 'Proyek' },
      model: { label: 'Model' },
      issueDay: { label: 'Ditagih setiap tanggal' },
      dueInDays: { label: 'Jatuh tempo setelah (hari)' },
      startsOn: { label: 'Mulai', show: formatDate },
      endsOn: { label: 'Berakhir', show: formatDate },
      lines: { label: 'Baris', isLong: true, show: (text) => readLines([text])[0]!.description || '(tanpa uraian)' },
    },
    values: retainer
      ? valuesOf(retainer)
      : {
          clientId: '',
          name: '',
          projectId: '',
          model: 'grow',
          issueDay: '1',
          dueInDays: '14',
          startsOn: '',
          endsOn: '',
          lines: [JSON.stringify(EMPTY_LINE)],
        },
    revision: retainer?.revision,
    url: retainer ? `${URL}/${retainer.id}` : URL,
    prepare: async (values) =>
      localRefusal({
        ...(values.clientId ? {} : { clientId: 'Pilih kliennya dulu.' }),
        ...(values.name.trim() ? {} : { name: 'Wajib diisi.' }),
        ...(wholeIn(values.issueDay, 1, 31) ? {} : { issueDay: 'Isi tanggal dari 1 sampai 31.' }),
        ...(wholeIn(values.dueInDays, 0, 365) ? {} : { dueInDays: 'Isi angka dari 0 sampai 365.' }),
        ...lineIssues(values.lines),
      }),
    toBody: (values) => ({
      ...values,
      projectId: values.projectId || null,
      model: values.model || null,
      issueDay: Number(values.issueDay),
      dueInDays: Number(values.dueInDays),
      startsOn: values.startsOn || null,
      endsOn: values.endsOn || null,
      lines: toLines(values.lines),
    }),
    latest: retainer && {
      url: `${URL}/${retainer.id}`,
      read: (latest: RetainerItem) => ({ values: valuesOf(latest), revision: latest.revision }),
    },
    onSaved,
  });
  return (
    <RecordFormView
      form={form}
      label={retainer ? 'Ubah retainer' : 'Tambah retainer'}
      submitLabel="Simpan retainer"
      onCancel={onCancel}
    >
      {retainer ? (
        <p>
          Untuk <strong className="cc-anywhere">{retainer.clientName}</strong>. Perubahan berlaku mulai draft berikutnya.
        </p>
      ) : (
        <FinanceClientPicker
          value={client}
          error={form.issues.clientId}
          onChange={(next) => {
            setClient(next);
            form.set('clientId', next?.id ?? '');
            form.set('projectId', '');
          }}
        />
      )}
      <TextField form={form} name="name" inputProps={{ maxLength: 200, placeholder: 'Contoh: Kelola media sosial' }} />
      {work.error ? <RefusalAlert refusal={work.error} onRetry={work.reload} /> : null}
      <div className="cc-form-pair">
        <SelectField form={form} name="projectId" optional empty="Tanpa proyek" options={work.projects} />
        <SelectField form={form} name="model" optional empty="Tanpa model" options={MODEL_OPTIONS} />
      </div>
      <div className="cc-form-pair">
        <TextField
          form={form}
          name="issueDay"
          hint="Di bulan yang lebih pendek: hari terakhir."
          inputProps={{ inputMode: 'numeric', maxLength: 2 }}
        />
        <TextField form={form} name="dueInDays" inputProps={{ inputMode: 'numeric', maxLength: 3 }} />
      </div>
      <div className="cc-form-pair">
        {isRunning ? (
          <p className="cc-ss-muted">
            {retainer.startsOn ? `Mulai ${formatDate(retainer.startsOn)}. ` : ''}Jeda dulu untuk mengubah tanggal mulainya.
          </p>
        ) : (
          <TextField form={form} name="startsOn" type="date" optional hint="Kosong: sejak diaktifkan." />
        )}
        <TextField form={form} name="endsOn" type="date" optional hint="Kosong: tanpa batas." />
      </div>
      <h3 className="cc-section-title">Ditagih setiap bulan</h3>
      <LineRows value={form.values.lines} issues={form.issues} onChange={(lines) => form.set('lines', lines)} />
    </RecordFormView>
  );
}
