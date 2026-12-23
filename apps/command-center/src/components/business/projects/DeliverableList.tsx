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
        title="Deliverable"
        noun="deliverable"
        items={deliverables.items}
        limitReached={deliverables.limitReached}
        empty="Belum ada deliverable."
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
                  <span>{UNIT_LABELS[item.unit]}</span>
                  <span>{item.assigneeName ?? 'Belum ada yang mengerjakan'}</span>
                  {needsNewAssignee(item.assigneeStatus, item.status) ? (
                    <span className="cc-due--late">perlu dipindahkan</span>
                  ) : null}
                  {item.status === 'selesai' ? null : <Due date={item.dueOn} today={today} />}
                </div>
                {item.linkUrl ? (
                  <a href={item.linkUrl} target="_blank" rel="noreferrer" className="cc-text-link">
                    Buka hasil<span className="cc-sr"> {item.title} (tab baru)</span>
                  </a>
                ) : access.publish && item.status === 'dikerjakan' ? (
                  <p className="cc-ss-muted">Isi tautan hasilnya untuk meminta persetujuan klien.</p>
                ) : null}
                {item.clientNote ? (
                  <div className="cc-answer">
                    <p>
                      <strong>Permintaan revisi klien</strong>
                    </p>
                    <p className="cc-multiline">{item.clientNote}</p>
                  </div>
                ) : null}
                {link && link.revokeReason !== 'diganti' ? <LinkFacts link={link} /> : null}
              </div>
              <div className="cc-actions">
                {access.publish && canBeRequested(item) ? (
                  <button type="button" className="cc-btn cc-btn--navy" onClick={() => onRequest(item)}>
                    Minta persetujuan<span className="cc-sr"> {item.title}</span>
                  </button>
                ) : null}
                {access.publish && link && item.status === 'review' ? (
                  <button type="button" className="cc-btn cc-btn--ghost" onClick={() => onReissue(link.id)}>
                    Buat tautan baru<span className="cc-sr"> {item.title}</span>
                  </button>
                ) : null}
                {access.publish && link && (link.state === 'aktif' || link.state === 'diputuskan') ? (
                  <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setClosing(link)}>
                    {link.state === 'aktif' ? 'Cabut tautan' : 'Tutup tautan'}
                    <span className="cc-sr"> {item.title}</span>
                  </button>
                ) : null}
                {access.edit ? (
                  <button type="button" className="cc-btn cc-btn--ghost" onClick={() => edit(item)}>
                    Ubah<span className="cc-sr"> {item.title}</span>
                  </button>
                ) : null}
                {access.delete && isRemovable ? (
                  <button type="button" className="cc-btn cc-btn--ghost" onClick={() => remove(item)}>
                    Hapus<span className="cc-sr"> {item.title}</span>
                  </button>
                ) : null}
              </div>
            </>
          );
        }}
      </ItemSection>
      <ConfirmDialog
        open={closing !== null}
        title={isAnswered ? 'Tutup tautan' : 'Cabut tautan'}
        submitLabel={isAnswered ? 'Tutup tautan' : 'Cabut tautan'}
        isDanger
        mutation={{
          method: 'POST',
          url: `/api/business/review-links/${closing?.id}/revoke`,
          body: isAnswered ? { confirmDecided: true } : {},
        }}
        onClose={() => setClosing(null)}
        onDone={() => {
          setClosing(null);
          notify(isAnswered ? 'Tautan ditutup. Jawaban klien tetap tercatat.' : 'Tautan dicabut.');
        }}
      >
        <p>
          {isAnswered
            ? 'Klien tidak bisa membuka halaman ini lagi, dan tautannya tidak bisa dibuat ulang. Jawabannya tetap tercatat.'
            : 'Klien tidak bisa membuka atau menjawab hasil ini lagi, sampai Anda membuat tautan baru.'}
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
        <span>{link.firstOpenedAt ? `Dibuka klien ${formatMoment(link.firstOpenedAt)}` : 'Belum dibuka klien'}</span>
        {link.state === 'aktif' ? <span>Bisa dijawab sampai {formatMoment(link.expiresAt)}</span> : null}
      </p>
      {link.decisions.map((answer) => (
        <p key={answer.decidedAt} className="cc-list-meta">
          <span>
            {DECISION_LABELS[answer.decision]} oleh {answer.decidedByName}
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
  unit: item.unit,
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
      title: { label: 'Nama deliverable' },
      unit: { label: 'Unit', show: labelOf(UNIT_LABELS) },
      status: { label: 'Status', show: labelOf(DELIVERABLE_STATUS_LABELS) },
      assigneeId: { label: 'Dikerjakan oleh', show: labelOf(Object.fromEntries(people)) },
      dueOn: { label: 'Tenggat', show: formatDate },
      linkUrl: { label: 'Tautan hasil' },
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
      label={item ? 'Ubah deliverable' : 'Tambah deliverable'}
      submitLabel="Simpan deliverable"
      onCancel={onCancel}
    >
      {isWaiting ? (
        <p className="cc-alert">
          Hasil ini sedang menunggu jawaban klien. Mengubah nama, status, atau tautan hasilnya menutup tautan klien.
        </p>
      ) : null}
      <TextField form={form} name="title" autoFocus inputProps={{ maxLength: 500 }} />
      <SelectField form={form} name="unit" options={optionsOf(UNIT_LABELS).filter(([unit]) => units.includes(unit as UnitSlug))} />
      <SelectField
        form={form}
        name="status"
        options={statuses.map((status) => [status, DELIVERABLE_STATUS_LABELS[status]] as const)}
      />
      <SelectField
        form={form}
        name="assigneeId"
        optional
        empty="Belum ada"
        options={people}
        hint="Angkanya deliverable yang sedang dikerjakan. Yang penuh tetap bisa dipilih."
      />
      <TextField form={form} name="dueOn" type="date" optional />
      <TextField
        form={form}
        name="linkUrl"
        type="url"
        optional
        hint="Yang dibuka klien saat diminta menyetujui. Diawali https://."
        inputProps={{ maxLength: 2000 }}
      />
    </RecordFormView>
  );
}
