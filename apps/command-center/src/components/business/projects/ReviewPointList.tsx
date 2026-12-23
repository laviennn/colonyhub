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
      title="Titik review"
      noun="titik review"
      items={reviewPoints.items}
      limitReached={reviewPoints.limitReached}
      empty="Belum ada titik review."
      canAdd={access.create}
      intro={
        access.publish && !canRequest && reviewPoints.items.length > 0 ? (
          <p className="cc-ss-muted">
            Untuk meminta persetujuan dari sini, isi dulu tautan hasil pada deliverable yang belum selesai.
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
                <span>Dilakukan {formatDate(item.doneOn)}</span>
              ) : (
                <>
                  <span>Rencana {formatDate(item.plannedOn)}</span>
                  {item.plannedOn < today ? <Due date={item.plannedOn} today={today} /> : null}
                </>
              )}
              {item.reviewLinkId ? <span>Sudah dikirim ke klien</span> : null}
            </div>
          </div>
          <div className="cc-actions">
            {access.publish && canRequest && !item.doneOn ? (
              <button type="button" className="cc-btn cc-btn--navy" onClick={() => onRequest(item)}>
                Minta persetujuan<span className="cc-sr"> untuk {item.title}</span>
              </button>
            ) : null}
            {access.edit ? (
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => edit(item)}>
                Ubah<span className="cc-sr"> {item.title}</span>
              </button>
            ) : null}
            {access.delete && !item.reviewLinkId ? (
              <button type="button" className="cc-btn cc-btn--ghost" onClick={() => remove(item)}>
                Hapus<span className="cc-sr"> {item.title}</span>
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
  title: { label: 'Nama titik review' },
  plannedOn: { label: 'Direncanakan pada', show: formatDate },
  doneOn: { label: 'Dilakukan pada', show: formatDate },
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
      label={item ? 'Ubah titik review' : 'Tambah titik review'}
      submitLabel="Simpan titik review"
      onCancel={onCancel}
    >
      <TextField form={form} name="title" autoFocus inputProps={{ maxLength: 200 }} />
      <TextField form={form} name="plannedOn" type="date" />
      <TextField form={form} name="doneOn" type="date" optional hint="Isi setelah hasilnya dibahas dengan klien." />
    </RecordFormView>
  );
}
