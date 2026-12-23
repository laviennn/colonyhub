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
      clientId: { label: 'Client' },
      name: { label: 'Retainer name' },
      projectId: { label: 'Project' },
      model: { label: 'Model' },
      issueDay: { label: 'Billing day of the month' },
      dueInDays: { label: 'Due after (days)' },
      startsOn: { label: 'Starts', show: formatDate },
      endsOn: { label: 'Ends', show: formatDate },
      lines: { label: 'Line', isLong: true, show: (text) => readLines([text])[0]!.description || '(no description)' },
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
        ...(values.clientId ? {} : { clientId: 'Choose the client first.' }),
        ...(values.name.trim() ? {} : { name: 'Required.' }),
        ...(wholeIn(values.issueDay, 1, 31) ? {} : { issueDay: 'Enter a day from 1 to 31.' }),
        ...(wholeIn(values.dueInDays, 0, 365) ? {} : { dueInDays: 'Enter a number from 0 to 365.' }),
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
      label={retainer ? 'Edit retainer' : 'Add retainer'}
      submitLabel="Save retainer"
      onCancel={onCancel}
    >
      {retainer ? (
        <p>
          For <strong className="cc-anywhere">{retainer.clientName}</strong>. Changes apply from the next draft.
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
      <TextField form={form} name="name" inputProps={{ maxLength: 200, placeholder: 'For example: Social media management' }} />
      {work.error ? <RefusalAlert refusal={work.error} onRetry={work.reload} /> : null}
      <div className="cc-form-pair">
        <SelectField form={form} name="projectId" optional empty="No project" options={work.projects} />
        <SelectField form={form} name="model" optional empty="No model" options={MODEL_OPTIONS} />
      </div>
      <div className="cc-form-pair">
        <TextField
          form={form}
          name="issueDay"
          hint="In shorter months: the last day."
          inputProps={{ inputMode: 'numeric', maxLength: 2 }}
        />
        <TextField form={form} name="dueInDays" inputProps={{ inputMode: 'numeric', maxLength: 3 }} />
      </div>
      <div className="cc-form-pair">
        {isRunning ? (
          <p className="cc-ss-muted">
            {retainer.startsOn ? `Starts ${formatDate(retainer.startsOn)}. ` : ''}Pause it first to change the start date.
          </p>
        ) : (
          <TextField form={form} name="startsOn" type="date" optional hint="Empty: from the day it is activated." />
        )}
        <TextField form={form} name="endsOn" type="date" optional hint="Empty: no end." />
      </div>
      <h3 className="cc-section-title">Billed every month</h3>
      <LineRows value={form.values.lines} issues={form.issues} onChange={(lines) => form.set('lines', lines)} />
    </RecordFormView>
  );
}
