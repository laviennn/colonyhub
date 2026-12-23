'use client';

import { useState } from 'react';
import { plural, MODEL_UNITS, todayJakarta, UNIT_SLUGS, type Model, type OpenItems } from '@colonyhub/content/business';
import type { ProjectRecord } from '@colonyhub/db';
import { ClientPicker, type PickedClient } from '../proposals/ClientPicker';
import { MODEL_LABELS } from '../proposals/labels';
import {
  ChoiceField,
  Choices,
  formatDate,
  labelOf,
  optionsOf,
  RecordFormView,
  RefusalAlert,
  SelectField,
  SidePanel,
  TextAreaField,
  TextField,
  UNIT_LABELS,
  useMutation,
  useRecordForm,
  type Fields,
  type Refusal,
} from '../shared';
import { assigneeOptions } from './assignees';
import type { Assignee, ProjectView } from './types';

type FormProps = { onCancel: () => void };
type Project = ProjectView['project'];

/* -------------------------------------------------------------------- new */

type NewValues = {
  clientId: string;
  name: string;
  model: string;
  units: string[];
  leadMemberId: string;
  startOn: string;
  dueOn: string;
  notes: string;
};

/** For work without a proposal. The approval of a proposal makes its project by itself. */
export function NewProjectForm({
  assignees,
  onSaved,
  onCancel,
}: FormProps & { assignees: Assignee[]; onSaved: (id: string) => void }) {
  const [client, setClient] = useState<PickedClient | null>(null);
  const form = useRecordForm<NewValues, Pick<ProjectRecord, 'id'>>({
    fields: {
      clientId: { label: 'Client' },
      name: { label: 'Project name' },
      model: { label: 'Model' },
      units: { label: 'Units' },
      leadMemberId: { label: 'Owner' },
      startOn: { label: 'Starts' },
      dueOn: { label: 'Due' },
      notes: { label: 'Notes' },
    },
    values: {
      clientId: '',
      name: '',
      model: 'seed',
      units: [...MODEL_UNITS.seed],
      leadMemberId: '',
      startOn: todayJakarta(),
      dueOn: '',
      notes: '',
    },
    url: '/api/business/projects',
    toBody: (values) => values,
    onSaved: ({ id }) => {
      onSaved(id);
      // Busy until the other page is there: another click would store a second project.
      return new Promise<void>(() => {});
    },
  });
  const { model } = form.values;
  return (
    <RecordFormView form={form} label="New project" submitLabel="New project" onCancel={onCancel}>
      <p className="cc-ss-muted">
        For work without a proposal. A project from a proposal is made automatically when the client approves it.
      </p>
      <ClientPicker
        url="/api/business/projects/clients"
        value={client}
        error={form.issues.clientId && 'Choose the client first.'}
        onChange={(next) => {
          setClient(next);
          form.set('clientId', next?.id ?? '');
        }}
      />
      <TextField form={form} name="name" inputProps={{ maxLength: 200 }} />
      <Choices
        legend="Model"
        options={optionsOf(MODEL_LABELS)}
        value={model}
        onChange={(next) => {
          form.set('model', next);
          form.set('units', [...MODEL_UNITS[next as Model]]);
        }}
      />
      {model === 'seed' ? null : (
        <p className="cc-ss-muted">{MODEL_LABELS[model as Model]} projects get a monthly cycle, from the month of the start date.</p>
      )}
      <ChoiceField form={form} name="units" options={optionsOf(UNIT_LABELS)} />
      <SelectField form={form} name="leadMemberId" optional empty="None yet" options={assigneeOptions(assignees, null)} />
      <div className="cc-form-pair">
        <TextField form={form} name="startOn" type="date" />
        <TextField form={form} name="dueOn" type="date" optional />
      </div>
      <TextAreaField form={form} name="notes" optional />
    </RecordFormView>
  );
}

/* ------------------------------------------------------------------- edit */

type EditValues = { name: string; units: string[]; leadMemberId: string; startOn: string; dueOn: string };

const editValuesOf = (project: Project): EditValues => ({
  name: project.name,
  units: UNIT_SLUGS.filter((unit) => project.units.includes(unit)),
  leadMemberId: project.leadMemberId ?? '',
  startOn: project.startOn,
  dueOn: project.dueOn ?? '',
});

const latestProject = <V,>(id: string, valuesOf: (project: Project) => V) => ({
  url: `/api/business/projects/${id}`,
  read: ({ project }: ProjectView) => ({ values: valuesOf(project), revision: project.revision }),
});

export function ProjectForm({
  project,
  assignees,
  onSaved,
  onCancel,
}: FormProps & { project: Project; assignees: Assignee[]; onSaved: () => void }) {
  const people = assigneeOptions(assignees, project.leadMemberId);
  const form = useRecordForm<EditValues, unknown>({
    fields: {
      name: { label: 'Project name' },
      units: { label: 'Units', show: labelOf(UNIT_LABELS) },
      leadMemberId: { label: 'Owner', show: labelOf(Object.fromEntries(people)) },
      startOn: { label: 'Starts', show: formatDate },
      dueOn: { label: 'Due', show: formatDate },
    },
    values: editValuesOf(project),
    revision: project.revision,
    url: `/api/business/projects/${project.id}`,
    toBody: ({ units, ...values }) => ({ ...values, units: UNIT_SLUGS.filter((unit) => units.includes(unit)) }),
    latest: latestProject(project.id, editValuesOf),
    onSaved,
  });
  return (
    <RecordFormView form={form} label="Edit project" submitLabel="Save changes" onCancel={onCancel}>
      <TextField form={form} name="name" autoFocus inputProps={{ maxLength: 200 }} />
      <ChoiceField form={form} name="units" options={optionsOf(UNIT_LABELS)} />
      <SelectField form={form} name="leadMemberId" optional empty="None yet" options={people} />
      <div className="cc-form-pair">
        <TextField form={form} name="startOn" type="date" />
        <TextField form={form} name="dueOn" type="date" optional />
      </div>
    </RecordFormView>
  );
}

const NOTES_FIELDS: Fields<{ notes: string }> = { notes: { label: 'Notes' } };
const notesOf = ({ notes }: Project) => ({ notes: notes ?? '' });

export function NotesForm({ project, onSaved, onCancel }: FormProps & { project: Project; onSaved: () => void }) {
  const form = useRecordForm<{ notes: string }, unknown>({
    fields: NOTES_FIELDS,
    values: notesOf(project),
    revision: project.revision,
    url: `/api/business/projects/${project.id}`,
    toBody: (values) => values,
    latest: latestProject(project.id, notesOf),
    onSaved,
  });
  return (
    <RecordFormView form={form} label="Edit notes" submitLabel="Save notes" onCancel={onCancel}>
      <TextAreaField form={form} name="notes" optional autoFocus rows={10} hint="Only for the team, the client does not see it." />
    </RecordFormView>
  );
}

/* -------------------------------------------------------------------- end */

const END = {
  close: {
    title: 'Finish project',
    submit: 'Finish project',
    text: 'The project moves to the Finished filter and its content cannot be changed until it is reopened.',
  },
  cancel: {
    title: 'Cancel project',
    submit: 'Cancel project',
    text: 'A cancelled project cannot be reopened.',
  },
} as const;

type EndProps = {
  verb: keyof typeof END;
  project: Project;
  /** How many results the client still has to answer. */
  waiting: number;
  onClose: () => void;
  onDone: () => void;
};

/** Finishes or cancels. When something is unfinished the server says how much, and a second press confirms that. */
export function EndProjectDialog({ verb, ...rest }: Omit<EndProps, 'verb'> & { verb: EndProps['verb'] | null }) {
  return (
    <SidePanel open={verb !== null} onClose={rest.onClose} title={verb ? END[verb].title : 'Project'} variant="dialog">
      {verb ? <EndForm key={verb} verb={verb} {...rest} /> : null}
    </SidePanel>
  );
}

function EndForm({ verb, project, waiting, onClose, onDone }: EndProps) {
  const { busy, send } = useMutation();
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState<OpenItems | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const { submit, text } = END[verb];
  const isCancel = verb === 'cancel';

  return (
    <form
      className="cc-form"
      noValidate
      aria-label={submit}
      onSubmit={async (event) => {
        event.preventDefault();
        const answer = await send({
          method: 'POST',
          url: `/api/business/projects/${project.id}/${verb}`,
          body: {
            expectedRevision: project.revision,
            ...(isCancel && { reason }),
            ...(open && { confirmOpenItems: open }),
          },
        });
        if (!answer) return;
        if (answer.ok) return onDone();
        setOpen(answer.openItems ?? null);
        setRefusal(answer.openItems ? null : answer);
      }}
    >
      <p>{text}</p>
      {project.model !== 'seed' ? (
        <p>The monthly billing of this project does not stop by itself. Stop it in Finance, under Retainers.</p>
      ) : null}
      {waiting > 0 ? (
        <p>
          {plural(waiting, 'result')} still waiting for an answer from the client. The link is closed, so the client can no longer answer.
        </p>
      ) : null}
      {isCancel ? (
        <div className="cc-field">
          <label htmlFor="cancel-reason">Reason for cancelling</label>
          <textarea
            id="cancel-reason"
            className="cc-textarea"
            rows={3}
            maxLength={500}
            data-autofocus
            aria-required
            aria-invalid={refusal?.issues.reason ? true : undefined}
            aria-describedby={refusal?.issues.reason ? 'cancel-reason-error' : undefined}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          {refusal?.issues.reason ? (
            <p id="cancel-reason-error" className="cc-ss-error">
              {refusal.issues.reason}
            </p>
          ) : null}
        </div>
      ) : null}
      {refusal ? <RefusalAlert refusal={refusal} /> : null}
      {open ? (
        <div role="alert" className="cc-alert cc-alert--error">
          <p>
            Not finished: {plural(open.deliverables, 'deliverable')} and {plural(open.milestones, 'milestone')} billed after completion.
            Unfinished milestones can no longer be billed.
          </p>
        </div>
      ) : null}
      <div className="cc-actions cc-form-actions">
        <button type="submit" className={`cc-btn ${isCancel ? 'cc-btn--danger' : 'cc-btn--navy'}`} aria-disabled={busy}>
          {busy ? 'One moment…' : open ? `${submit} anyway` : submit}
        </button>
        <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={busy} onClick={() => (busy ? undefined : onClose())}>
          Back
        </button>
      </div>
    </form>
  );
}
