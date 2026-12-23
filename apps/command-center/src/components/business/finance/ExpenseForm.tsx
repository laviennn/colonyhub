'use client';

import { useState } from 'react';
import { formatRupiah, parseRupiah, todayJakarta } from '@colonyhub/content/business';
import type { PickedClient } from '../proposals/ClientPicker';
import { FileUpload } from '../FileUpload';
import {
  ChoiceField,
  formatDate,
  labelOf,
  optionsOf,
  RecordFormView,
  RefusalAlert,
  rupiahText,
  SelectField,
  TextAreaField,
  TextField,
  useRecordForm,
} from '../shared';
import { FUND_LABELS } from './labels';
import { AMOUNT_HELP } from './lines';
import { AmountField, FinanceClientPicker, localRefusal, useClientWork } from './parts';
import type { Category, ExpenseItem, Member, SavedExpense } from './types';

const URL = '/api/business/expenses';

/** `edit` changes what no report adds up. `replace` cancels the old record and stores a corrected one. */
export type ExpenseMode = 'new' | 'edit' | 'replace';

type Values = {
  amount: string;
  categoryKey: string;
  spentOn: string;
  description: string;
  fund: string;
  clientId: string;
  projectId: string;
  teamMemberId: string;
  vendor: string;
  proofFileId: string;
  proofUrl: string;
  reason: string;
};

const valuesOf = (expense: SavedExpense | ExpenseItem): Values => ({
  amount: rupiahText(expense.amount),
  categoryKey: expense.categoryKey,
  spentOn: expense.spentOn,
  description: expense.description,
  fund: expense.fund,
  clientId: expense.clientId ?? '',
  projectId: expense.projectId ?? '',
  teamMemberId: expense.teamMemberId ?? '',
  vendor: expense.vendor ?? '',
  proofFileId: expense.proofFileId ?? '',
  proofUrl: expense.proofUrl ?? '',
  reason: '',
});

export function ExpenseForm({
  mode,
  expense,
  categories,
  members,
  onSaved,
  onCancel,
}: {
  mode: ExpenseMode;
  /** The one that is changed or replaced. */
  expense?: ExpenseItem;
  categories: Category[];
  members: Member[];
  onSaved: (expense: SavedExpense) => void;
  onCancel: () => void;
}) {
  const today = todayJakarta();
  const isLocked = mode === 'edit';
  const [client, setClient] = useState<PickedClient | null>(
    expense?.clientId ? { id: expense.clientId, name: expense.clientName ?? '' } : null,
  );
  const project = expense?.projectId ? { id: expense.projectId, name: expense.projectName ?? '' } : null;
  const work = useClientWork(isLocked ? null : client, { project });
  const categoryNames = Object.fromEntries(categories.map(({ key, label }) => [key, label]));
  // What the record has stays in the list, also when nobody can choose it any more.
  const categoryOptions = categories
    .filter(({ key, active }) => active || key === expense?.categoryKey)
    .map(({ key, label }) => [key, label] as const);
  const memberOptions = members.map(({ id, name }) => [id, name] as const);
  if (expense?.teamMemberId && !members.some(({ id }) => id === expense.teamMemberId)) {
    memberOptions.unshift([expense.teamMemberId, expense.teamMemberName ?? '']);
  }

  const toBody = ({ reason, ...values }: Values) => ({
    ...values,
    amount: parseRupiah(values.amount) ?? 0,
    ...(mode === 'replace' && { reason }),
  });
  const form = useRecordForm<Values, SavedExpense>({
    fields: {
      amount: { label: 'Nominal (Rp)' },
      categoryKey: { label: 'Kategori', show: labelOf(categoryNames) },
      spentOn: { label: 'Tanggal', show: formatDate },
      description: { label: 'Keterangan' },
      fund: { label: 'Dibayar dari', show: labelOf(FUND_LABELS) },
      clientId: { label: 'Klien' },
      projectId: { label: 'Proyek' },
      teamMemberId: { label: 'Freelancer atau anggota tim', show: labelOf(Object.fromEntries(memberOptions)) },
      vendor: { label: 'Dibayarkan kepada' },
      proofFileId: { label: 'Berkas bukti', show: () => 'berkas lain' },
      proofUrl: { label: 'Tautan bukti' },
      reason: { label: 'Alasan perbaikan' },
    },
    values: expense
      ? valuesOf(expense)
      : {
          amount: '',
          categoryKey: '',
          spentOn: today,
          description: '',
          fund: 'bisnis',
          clientId: '',
          projectId: '',
          teamMemberId: '',
          vendor: '',
          proofFileId: '',
          proofUrl: '',
          reason: '',
        },
    revision: isLocked ? expense?.revision : undefined,
    url: isLocked ? `${URL}/${expense?.id}` : URL,
    prepare: async (values) =>
      localRefusal({
        ...(parseRupiah(values.amount) === null ? { amount: values.amount.trim() ? AMOUNT_HELP : 'Wajib diisi.' } : {}),
        ...(values.categoryKey ? {} : { categoryKey: 'Pilih kategorinya.' }),
        ...(values.spentOn ? {} : { spentOn: 'Wajib diisi.' }),
        ...(values.description.trim() ? {} : { description: 'Wajib diisi.' }),
        ...(values.fund === 'titipan' && !values.clientId ? { clientId: 'Pilih klien pemilik dana titipan ini.' } : {}),
        ...(mode === 'replace' && !values.reason.trim() ? { reason: 'Wajib diisi.' } : {}),
      }),
    toBody,
    mutation:
      mode === 'replace'
        ? (values) => ({
            method: 'POST',
            url: `${URL}/${expense!.id}/replace`,
            body: { expectedRevision: expense!.revision, patch: toBody(values) },
          })
        : undefined,
    latest: isLocked
      ? {
          url: `${URL}/${expense?.id}`,
          read: (latest: SavedExpense) =>
            latest.status === 'sah' ? { values: valuesOf(latest), revision: latest.revision } : null,
        }
      : undefined,
    onSaved,
  });
  const { values, issues } = form;
  const hasProof = values.proofFileId !== '';

  return (
    <RecordFormView
      form={form}
      label={mode === 'new' ? 'Catat pengeluaran' : mode === 'edit' ? 'Ubah pengeluaran' : 'Perbaiki pengeluaran'}
      submitLabel={mode === 'replace' ? 'Simpan perbaikan' : 'Simpan pengeluaran'}
      onCancel={onCancel}
    >
      {isLocked && expense ? (
        <p className="cc-ss-muted">
          {formatRupiah(expense.amount)} pada {formatDate(expense.spentOn)}, {FUND_LABELS[expense.fund]}
          {expense.clientName ? `, ${expense.clientName}` : ''}. Untuk mengubah nominal, tanggal, dana, klien, atau proyek,
          pakai Perbaiki.
        </p>
      ) : (
        <>
          {mode === 'replace' ? (
            <>
              <p className="cc-ss-muted">
                Catatan lama dibatalkan dan tetap terlihat di filter Batal. Yang dihitung hanya penggantinya.
              </p>
              <TextAreaField form={form} name="reason" rows={2} autoFocus />
            </>
          ) : null}
          <AmountField form={form} name="amount" autoFocus={mode === 'new'} />
        </>
      )}
      <SelectField form={form} name="categoryKey" empty="Pilih kategori" options={categoryOptions} autoFocus={isLocked} />
      {isLocked ? null : <TextField form={form} name="spentOn" type="date" inputProps={{ max: today }} />}
      <TextField form={form} name="description" inputProps={{ maxLength: 500 }} />
      <div className="cc-stack cc-stack--tight">
        {hasProof && values.proofFileId === expense?.proofFileId ? (
          <a href={`/api/business/files/${values.proofFileId}`} target="_blank" rel="noreferrer" className="cc-text-link">
            Lihat bukti yang tersimpan<span className="cc-sr"> (tab baru)</span>
          </a>
        ) : null}
        <FileUpload
          purpose="pengeluaran"
          label={hasProof && expense?.proofFileId ? 'Ganti foto atau berkas bukti' : 'Foto atau berkas bukti (opsional)'}
          onUploaded={({ id }) => form.set('proofFileId', id)}
        />
        {issues.proofFileId ? <p className="cc-ss-error">{issues.proofFileId}</p> : null}
      </div>
      <TextField
        form={form}
        name="proofUrl"
        type="url"
        optional
        hint="Jika buktinya ada di tempat lain. Diawali https://."
        inputProps={{ maxLength: 2048 }}
      />
      {isLocked ? null : (
        <>
          <ChoiceField
            form={form}
            name="fund"
            options={optionsOf(FUND_LABELS)}
            hint="Budget klien (titipan) tidak dihitung sebagai pengeluaran colonyhub, tetapi mengurangi saldo titipan klien itu."
          />
          <FinanceClientPicker
            value={client}
            error={issues.clientId}
            optional={values.fund !== 'titipan'}
            onChange={(next) => {
              setClient(next);
              form.set('clientId', next?.id ?? '');
              // A project belongs to one client.
              form.set('projectId', '');
            }}
          />
          {work.error ? <RefusalAlert refusal={work.error} onRetry={work.reload} /> : null}
          {client ? (
            <SelectField form={form} name="projectId" optional empty="Tanpa proyek" options={work.projects} />
          ) : null}
        </>
      )}
      {memberOptions.length > 0 ? (
        <SelectField form={form} name="teamMemberId" optional empty="Tidak ada" options={memberOptions} />
      ) : null}
      <TextField form={form} name="vendor" optional inputProps={{ maxLength: 160 }} />
    </RecordFormView>
  );
}
