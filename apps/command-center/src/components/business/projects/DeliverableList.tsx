'use client';

import { useState } from 'react';
import { DELIVERABLE_STATUSES, needsNewAssignee, type UnitSlug } from '@colonyhub/content/business';
import { ConfirmDialog } from '../proposals/ConfirmDialog';
import { DECISION_LABELS, LINK_STATE_LABELS } from '../proposals/labels';
import {
  formatDate,
  formatMoment,
  labelOf,
  optionsOf,
  RecordFormView,
  SelectField,
  TextField,
  UNIT_LABELS,
  useNotice,
  useRecordForm,
} from '../shared';
import { assigneeOptions } from './assignees';
import { itemForm, itemUrl } from './items';
import { ItemSection } from './ItemSection';
import { DELIVERABLE_STATUS_LABELS } from './labels';
import { DeliverableStatusBadge, Due } from './parts';
import type { Assignee, DeliverableLinkView, DeliverableView, ProjectAccess, ProjectView } from './types';

/** Whether the client can be asked to approve it now. */
export const canBeRequested = ({ status, linkUrl }: DeliverableView) =>
  linkUrl !== null && (status === 'belum' || status === 'dikerjakan');

/** What the team delivers, and what the client said about it. */
export function DeliverableList({
  detail: { project, deliverables },
  assignees,
  today,
  access,
  onRequest,
  onReissue,
}: {
  detail: ProjectView;
  assignees: Assignee[];
  today: string;
  access: ProjectAccess;
  onRequest: (item: DeliverableView) => void;
  onReissue: (linkId: string) => void;
}) {
  const [closing, setClosing] = useState<DeliverableLinkView | null>(null);
  const notify = useNotice();
  const isAnswered = closing?.state === 'diputuskan';
  return (
    <>
      <ItemSection
        id="project-deliverables"
        title="Deliverables"
        noun="deliverable"
        items={deliverables.items}
        limitReached={deliverables.limitReached}
        empty="No deliverables yet."
        canAdd={access.create}
        removeUrl={(item) => `${itemUrl(project.id, 'deliverables', item.id)}/remove`}
        nameOf={({ title }) => title}
        form={(props) => (
          <DeliverableForm projectId={project.id} units={project.units} assignees={assignees} {...props} />
        )}
      >
        {(item, { edit, remove }) => {
          const [link] = item.links;
          const isRemovable = item.sourceScopeId === null && item.links.length === 0;
          return (
            <>
              <div className="cc-list-main">
                <p className="cc-list-title">{item.title}</p>
                <div className="cc-list-meta">
                  <DeliverableStatusBadge status={item.status} />
                  {item.unit ? <span>{UNIT_LABELS[item.unit]}</span> : null}
                  <span>{item.assigneeName ?? 'Nobody is working on it yet'}</span>
                  {needsNewAssignee(item.assigneeStatus, item.status) ? (
                    <span className="cc-due--late">needs to be reassigned</span>
                  ) : null}
                  {item.status === 'selesai' ? null : <Due date={item.dueOn} today={today} />}
                </div>
                {item.linkUrl ? (
                  <a href={item.linkUrl} target="_blank" rel="noreferrer" className="cc-text-link">
                    Open result<span className="cc-sr"> {item.title} (new tab)</span>
                  </a>
                ) : access.publish && item.status === 'dikerjakan' ? (
                  <p className="cc-ss-muted">Add the link to the result to ask for client approval.</p>
                ) : null}
                {item.clientNote ? (
                  <div className="cc-answer">
                    <p>
                      <strong>Changes the client asked for</strong>
                    </p>
                    <p className="cc-multiline">{item.clientNote}</p>
                  </div>
                ) : null}
                {link && link.revokeReason !== 'diganti' ? <LinkFacts link={link} /> : null}
              </div>
              <div className="cc-actions">
                {access.publish && canBeRequested(item) ? (
                  <button type="button" className="cc-btn cc-btn--navy" onClick={() => onRequest(item)}>
                    Ask for approval<span className="cc-sr"> {item.title}</span>
                  </button>
                ) : null}
                {access.publish && link && item.status === 'review' ? (
                  <button type="button" className="cc-btn cc-btn--ghost" onClick={() => onReissue(link.id)}>
                    Create new link<span className="cc-sr"> {item.title}</span>
                  </button>
                ) : null}
                {access.publish && link && (link.state === 'aktif' || link.state === 'diputuskan') ? (
                  <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setClosing(link)}>
                    {link.state === 'aktif' ? 'Revoke link' : 'Close link'}
                    <span className="cc-sr"> {item.title}</span>
                  </button>
                ) : null}
                {access.edit ? (
                  <button type="button" className="cc-btn cc-btn--ghost" onClick={() => edit(item)}>
                    Edit<span className="cc-sr"> {item.title}</span>
                  </button>
                ) : null}
                {access.delete && isRemovable ? (
                  <button type="button" className="cc-btn cc-btn--ghost" onClick={() => remove(item)}>
                    Delete<span className="cc-sr"> {item.title}</span>
                  </button>
                ) : null}
              </div>
            </>
          );
        }}
      </ItemSection>
      <ConfirmDialog
        open={closing !== null}
        title={isAnswered ? 'Close link' : 'Revoke link'}
        submitLabel={isAnswered ? 'Close link' : 'Revoke link'}
        isDanger
        mutation={{
          method: 'POST',
          url: `/api/business/review-links/${closing?.id}/revoke`,
          body: isAnswered ? { confirmDecided: true } : {},
        }}
        onClose={() => setClosing(null)}
        onDone={() => {
          setClosing(null);
          notify(isAnswered ? 'Link closed. The answer of the client is kept.' : 'Link revoked.');
        }}
      >
        <p>
          {isAnswered
            ? 'The client can no longer open this page, and the link cannot be made again. The answer is kept.'
            : 'The client can no longer open or answer this result until you create a new link.'}
        </p>
      </ConfirmDialog>
    </>
  );
}

function LinkFacts({ link }: { link: DeliverableLinkView }) {
  return (
    <div className="cc-stack cc-stack--tight">
      <p className="cc-list-meta">
        <span>{LINK_STATE_LABELS[link.state]}</span>
        <span>{link.firstOpenedAt ? `Opened by client ${formatMoment(link.firstOpenedAt)}` : 'Not opened by client yet'}</span>
        {link.state === 'aktif' ? <span>Can be answered until {formatMoment(link.expiresAt)}</span> : null}
      </p>
      {link.decisions.map((answer) => (
        <p key={answer.decidedAt} className="cc-list-meta">
          <span>
            {DECISION_LABELS[answer.decision]} by {answer.decidedByName}
          </span>
          <span>{formatMoment(answer.decidedAt)}</span>
        </p>
      ))}
    </div>
  );
}

type Values = { title: string; unit: string; status: string; assigneeId: string; dueOn: string; linkUrl: string };

const valuesOf = (item: DeliverableView): Values => ({
  title: item.title,
  unit: item.unit ?? '',
  status: item.status,
  assigneeId: item.assigneeId ?? '',
  dueOn: item.dueOn ?? '',
  linkUrl: item.linkUrl ?? '',
});

function DeliverableForm({
  projectId,
  units,
  assignees,
  item,
  onSaved,
  onCancel,
}: {
  projectId: string;
  units: UnitSlug[];
  assignees: Assignee[];
  item: DeliverableView | undefined;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const people = assigneeOptions(assignees, item?.assigneeId ?? null);
  const form = useRecordForm<Values, unknown>({
    fields: {
      title: { label: 'Deliverable name' },
      unit: { label: 'Unit', show: labelOf(UNIT_LABELS) },
      status: { label: 'Status', show: labelOf(DELIVERABLE_STATUS_LABELS) },
      assigneeId: { label: 'Assigned to', show: labelOf(Object.fromEntries(people)) },
      dueOn: { label: 'Due', show: formatDate },
      linkUrl: { label: 'Link to result' },
    },
    values: item
      ? valuesOf(item)
      : { title: '', unit: units[0] ?? '', status: 'belum', assigneeId: '', dueOn: '', linkUrl: '' },
    ...itemForm(projectId, 'deliverables', item, valuesOf),
    toBody: (values) => values,
    onSaved,
  });
  const isWaiting = form.stored.status === 'review';
  const statuses = DELIVERABLE_STATUSES.filter((status) => status !== 'review' || isWaiting);
  return (
    <RecordFormView
      form={form}
      label={item ? 'Edit deliverable' : 'Add deliverable'}
      submitLabel="Save deliverable"
      onCancel={onCancel}
    >
      {isWaiting ? (
        <p className="cc-alert">
          This result is waiting for an answer from the client. Changing the name, status or result link closes the link of the client.
        </p>
      ) : null}
      <TextField form={form} name="title" autoFocus inputProps={{ maxLength: 500 }} />
      <SelectField form={form} name="unit" optional empty="No unit" options={optionsOf(UNIT_LABELS).filter(([unit]) => units.includes(unit as UnitSlug))} />
      <SelectField
        form={form}
        name="status"
        options={statuses.map((status) => [status, DELIVERABLE_STATUS_LABELS[status]] as const)}
      />
      <SelectField
        form={form}
        name="assigneeId"
        optional
        empty="None yet"
        options={people}
        hint="The number is how many deliverables are in progress. You can still choose someone who is full."
      />
      <TextField form={form} name="dueOn" type="date" optional />
      <TextField
        form={form}
        name="linkUrl"
        type="url"
        optional
        hint="What the client opens when asked to approve. Starts with https://."
        inputProps={{ maxLength: 2000 }}
      />
    </RecordFormView>
  );
}
