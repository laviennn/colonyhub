'use client';

import {
  canMoveLead,
  LEAD_STAGES,
  OPEN_LEAD_STAGES,
  shiftDate,
  todayJakarta,
  type LeadStage,
} from '@colonyhub/content/business';
import type { Person } from '@colonyhub/db';
import {
  ChoiceField,
  formatDate,
  labelOf,
  optionsOf,
  RecordFormView,
  SelectField,
  SOURCE_LABELS,
  TextAreaField,
  TextField,
  UNIT_LABELS,
  useRecordForm,
  type Fields,
} from '../shared';
import { CHANNEL_LABELS, LEAD_STAGE_LABELS } from './labels';
import { ownerOptions } from './owners';
import type { LeadItem, SavedLead } from './types';

type FormProps<T> = { lead: LeadItem; onSaved: (value: T) => void; onCancel: () => void };

const urlOf = (lead: LeadItem) => `/api/business/leads/${lead.id}`;

/* ------------------------------------------------------------------- move */

type MoveValues = { stage: string; lostReason: string };

const MOVE_FIELDS: Fields<MoveValues> = {
  stage: { label: 'Pindahkan ke', show: labelOf(LEAD_STAGE_LABELS) },
  lostReason: { label: 'Alasan kalah' },
};

const moveValuesOf = (lead: LeadItem): MoveValues => ({ stage: lead.stage, lostReason: lead.lostReason ?? '' });

/** The stage after this one, or the only one a closed lead can go back to. */
function nextStage(stage: LeadStage): LeadStage {
  const next = LEAD_STAGES[OPEN_LEAD_STAGES.findIndex((open) => open === stage) + 1]!;
  return canMoveLead(stage, next) ? next : 'dihubungi';
}

/** Moves a lead to another stage without a mouse. Only stages it can go to are offered. */
export function MoveLeadForm({ lead, onSaved, onCancel }: FormProps<SavedLead>) {
  const form = useRecordForm<MoveValues, SavedLead>({
    fields: MOVE_FIELDS,
    values: moveValuesOf(lead),
    draft: { stage: nextStage(lead.stage) },
    revision: lead.revision,
    url: urlOf(lead),
    toBody: ({ stage, lostReason }) => (stage === 'kalah' ? { stage, lostReason } : { stage }),
    latest: {
      url: urlOf(lead),
      read: (latest: LeadItem) => ({ values: moveValuesOf(latest), revision: latest.revision }),
    },
    onSaved,
  });
  const stages = LEAD_STAGES.filter((stage) => canMoveLead(form.stored.stage as LeadStage, stage));
  return (
    <RecordFormView form={form} label="Pindahkan prospek" submitLabel="Pindahkan" onCancel={onCancel}>
      <ChoiceField
        form={form}
        name="stage"
        autoFocus
        layout="list"
        options={stages.map((stage) => [stage, LEAD_STAGE_LABELS[stage]])}
      />
      {form.values.stage === 'kalah' ? (
        <TextAreaField form={form} name="lostReason" hint="Contoh: anggaran belum cocok, atau memilih pihak lain." />
      ) : null}
    </RecordFormView>
  );
}

/* ------------------------------------------------------------------- edit */

type LeadValues = {
  stage: string;
  title: string;
  source: string;
  sourceDetail: string;
  units: string[];
  receivedOn: string;
  nextAction: string;
  nextActionOn: string;
  ownerId: string;
  lostReason: string;
};

const leadValuesOf = (lead: LeadItem): LeadValues => ({
  stage: lead.stage,
  title: lead.title,
  source: lead.source,
  sourceDetail: lead.sourceDetail ?? '',
  units: lead.units,
  receivedOn: lead.receivedOn,
  nextAction: lead.nextAction ?? '',
  nextActionOn: lead.nextActionOn ?? '',
  ownerId: lead.ownerId ?? '',
  lostReason: lead.lostReason ?? '',
});

export function LeadForm({ lead, people, onSaved, onCancel }: FormProps<SavedLead> & { people: Person[] }) {
  const owners = ownerOptions(people, lead.ownerId);
  const form = useRecordForm<LeadValues, SavedLead>({
    fields: {
      stage: { label: 'Tahap', show: labelOf(LEAD_STAGE_LABELS) },
      title: { label: 'Kebutuhan' },
      source: { label: 'Sumber', show: labelOf(SOURCE_LABELS) },
      sourceDetail: { label: 'Keterangan sumber' },
      units: { label: 'Unit', show: labelOf(UNIT_LABELS) },
      receivedOn: { label: 'Tanggal masuk', show: formatDate },
      nextAction: { label: 'Tindak lanjut' },
      nextActionOn: { label: 'Tanggal tindak lanjut', show: formatDate },
      ownerId: { label: 'Penanggung jawab', show: labelOf(Object.fromEntries(owners)) },
      lostReason: { label: 'Alasan kalah' },
    },
    values: leadValuesOf(lead),
    revision: lead.revision,
    url: urlOf(lead),
    // The stage is only here to notice that someone moved the lead. MoveLeadForm changes it.
    toBody: ({ stage, lostReason, ...values }) => (stage === 'kalah' ? { ...values, lostReason } : values),
    latest: {
      url: urlOf(lead),
      read: (latest: LeadItem) => ({ values: leadValuesOf(latest), revision: latest.revision }),
    },
    onSaved,
  });
  return (
    <RecordFormView form={form} label="Ubah prospek" submitLabel="Simpan perubahan" onCancel={onCancel}>
      <TextField form={form} name="title" autoFocus inputProps={{ maxLength: 200 }} />
      <ChoiceField form={form} name="units" optional options={optionsOf(UNIT_LABELS)} />
      <SelectField form={form} name="source" options={optionsOf(SOURCE_LABELS)} />
      <TextField
        form={form}
        name="sourceDetail"
        optional
        hint="Contoh: judul artikel, atau siapa yang mereferensikan."
        inputProps={{ maxLength: 200 }}
      />
      <TextField form={form} name="receivedOn" type="date" />
      <TextField form={form} name="nextAction" optional inputProps={{ maxLength: 200 }} />
      <TextField form={form} name="nextActionOn" type="date" optional />
      <SelectField form={form} name="ownerId" optional empty="Belum ada" options={owners} />
      {form.values.stage === 'kalah' ? <TextAreaField form={form} name="lostReason" /> : null}
    </RecordFormView>
  );
}

/* --------------------------------------------------------------- activity */

type ActivityValues = { happenedOn: string; channel: string; summary: string };

const ACTIVITY_FIELDS: Fields<ActivityValues> = {
  happenedOn: { label: 'Tanggal' },
  channel: { label: 'Lewat', show: labelOf(CHANNEL_LABELS) },
  summary: { label: 'Ringkasan' },
};

export function ActivityForm({ lead, onSaved, onCancel }: FormProps<unknown>) {
  const form = useRecordForm<ActivityValues, unknown>({
    fields: ACTIVITY_FIELDS,
    values: { happenedOn: todayJakarta(), channel: 'whatsapp', summary: '' },
    url: `${urlOf(lead)}/activities`,
    toBody: (values) => values,
    onSaved,
  });
  return (
    <RecordFormView form={form} label="Catat aktivitas" submitLabel="Simpan aktivitas" onCancel={onCancel}>
      <TextAreaField form={form} name="summary" autoFocus hint="Apa yang dibicarakan dan apa hasilnya." />
      <ChoiceField form={form} name="channel" options={optionsOf(CHANNEL_LABELS)} />
      <TextField form={form} name="happenedOn" type="date" />
    </RecordFormView>
  );
}

/* -------------------------------------------------------------- follow-up */

type FollowUpValues = { nextActionOn: string; nextAction: string };

const FOLLOW_UP_FIELDS: Fields<FollowUpValues> = {
  nextActionOn: { label: 'Tanggal tindak lanjut berikutnya', show: formatDate },
  nextAction: { label: 'Yang akan dilakukan' },
};

const followUpValuesOf = (lead: LeadItem): FollowUpValues => ({
  nextActionOn: lead.nextActionOn ?? '',
  nextAction: lead.nextAction ?? '',
});

/** Offered right after an activity, while it is still clear what comes next. */
export function FollowUpForm({ lead, onSaved, onCancel }: FormProps<SavedLead>) {
  const today = todayJakarta();
  const isPlanned = lead.nextActionOn !== null && lead.nextActionOn > today;
  const form = useRecordForm<FollowUpValues, SavedLead>({
    fields: FOLLOW_UP_FIELDS,
    values: followUpValuesOf(lead),
    draft: isPlanned ? undefined : { nextActionOn: shiftDate(today, { days: 1 }), nextAction: '' },
    revision: lead.revision,
    url: urlOf(lead),
    toBody: (values) => values,
    latest: {
      url: urlOf(lead),
      read: (latest: LeadItem) => ({ values: followUpValuesOf(latest), revision: latest.revision }),
    },
    onSaved,
  });
  return (
    <RecordFormView
      form={form}
      label="Tindak lanjut berikutnya"
      submitLabel="Simpan tindak lanjut"
      onCancel={onCancel}
      cancelLabel="Lewati"
    >
      <TextField form={form} name="nextActionOn" type="date" autoFocus />
      <TextField form={form} name="nextAction" optional inputProps={{ maxLength: 200 }} />
    </RecordFormView>
  );
}
