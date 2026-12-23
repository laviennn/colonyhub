'use client';

import { formatDate, RecordFormView, TextField, useRecordForm, type Fields } from '../shared';
import { itemForm, itemUrl } from './items';
import { ItemSection } from './ItemSection';
import { Due } from './parts';
import type { ProjectAccess, ProjectView, ReviewPointView } from './types';

/** The planned moments to show the client something. */
export function ReviewPointList({
  detail: { project, reviewPoints },
  today,
  access,
  canRequest,
  onRequest,
}: {
  detail: ProjectView;
  today: string;
  access: ProjectAccess;
  /** Whether there is a result that can be sent. */
  canRequest: boolean;
  onRequest: (point: ReviewPointView) => void;
}) {
  return (
    <ItemSection
      id="project-review-points"
      title="Review points"
      noun="review point"
      items={reviewPoints.items}
      limitReached={reviewPoints.limitReached}
      empty="No review points yet."
      canAdd={access.create}
      intro={
        access.publish && !canRequest && reviewPoints.items.length > 0 ? (
          <p className="cc-ss-muted">
            To ask for approval from here, first add a result link to an unfinished deliverable.
          </p>
        ) : null
      }
      removeUrl={(item) => `${itemUrl(project.id, 'reviewPoints', item.id)}/remove`}
      nameOf={({ title }) => title}
      form={(props) => <ReviewPointForm projectId={project.id} {...props} />}
    >
      {(item, { edit, remove }) => (
        <>
          <div className="cc-list-main">
            <p className="cc-list-title">{item.title}</p>
            <div className="cc-list-meta">
              {item.doneOn ? (
                <span>Held {formatDate(item.doneOn)}</span>
              ) : (
                <>
                  <span>Planned {formatDate(item.plannedOn)}</span>
                  {item.plannedOn < today ? <Due date={item.plannedOn} today={today} /> : null}
                </>
              )}
              {item.reviewLinkId ? <span>Sent to client</span> : null}
            </div>
          </div>
          <div className="cc-actions">
            {access.publish && canRequest && !item.doneOn ? (
              <button type="button" className="cc-btn cc-btn--navy" onClick={() => onRequest(item)}>
                Ask for approval<span className="cc-sr"> for {item.title}</span>
              </button>
            ) : null}
            {access.edit ? (
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => edit(item)}>
                Edit<span className="cc-sr"> {item.title}</span>
              </button>
            ) : null}
            {access.delete && !item.reviewLinkId ? (
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => remove(item)}>
                Delete<span className="cc-sr"> {item.title}</span>
              </button>
            ) : null}
          </div>
        </>
      )}
    </ItemSection>
  );
}

type Values = { title: string; plannedOn: string; doneOn: string };

const FIELDS: Fields<Values> = {
  title: { label: 'Review point name' },
  plannedOn: { label: 'Planned for', show: formatDate },
  doneOn: { label: 'Held on', show: formatDate },
};

const valuesOf = ({ title, plannedOn, doneOn }: ReviewPointView): Values => ({ title, plannedOn, doneOn: doneOn ?? '' });

function ReviewPointForm({
  projectId,
  item,
  onSaved,
  onCancel,
}: {
  projectId: string;
  item: ReviewPointView | undefined;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const form = useRecordForm<Values, unknown>({
    fields: FIELDS,
    values: item ? valuesOf(item) : { title: '', plannedOn: '', doneOn: '' },
    ...itemForm(projectId, 'reviewPoints', item, valuesOf),
    toBody: (values) => values,
    onSaved,
  });
  return (
    <RecordFormView
      form={form}
      label={item ? 'Edit review point' : 'Add review point'}
      submitLabel="Save review point"
      onCancel={onCancel}
    >
      <TextField form={form} name="title" autoFocus inputProps={{ maxLength: 200 }} />
      <TextField form={form} name="plannedOn" type="date" />
      <TextField form={form} name="doneOn" type="date" optional hint="Fill this in after the result was discussed with the client." />
    </RecordFormView>
  );
}
