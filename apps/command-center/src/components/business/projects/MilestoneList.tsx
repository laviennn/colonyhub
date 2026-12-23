'use client';

import { useState } from 'react';
import { formatRupiah } from '@colonyhub/content/business';
import { MilestoneInvoiceButton } from '../finance/ProjectFinance';
import { ConfirmDialog } from '../proposals/ConfirmDialog';
import {
  formatDate,
  labelOf,
  optionsOf,
  RecordFormView,
  rupiahText,
  rupiahValue,
  SelectField,
  TextField,
  useNotice,
  useRecordForm,
} from '../shared';
import { itemForm, itemUrl } from './items';
import { ItemSection } from './ItemSection';
import { BILL_WHEN_LABELS, MILESTONE_STATUS_LABELS } from './labels';
import { Due } from './parts';
import type { MilestoneView, ProjectAccess, ProjectView } from './types';

/** Steps of the work. Finishing one can make its amount ready to bill, so that is asked about first. */
export function MilestoneList({
  detail: { project, milestones },
  today,
  access,
  canBill,
}: {
  detail: ProjectView;
  today: string;
  access: ProjectAccess;
  canBill: boolean;
}) {
  const [turning, setTurning] = useState<MilestoneView | null>(null);
  const notify = useNotice();
  const isUndo = turning?.status === 'selesai';
  return (
    <>
      <ItemSection
        id="project-milestones"
        title="Milestone"
        noun="milestone"
        items={milestones.items}
        limitReached={milestones.limitReached}
        empty="Belum ada milestone."
        canAdd={access.create}
        removeUrl={(item) => `${itemUrl(project.id, 'milestones', item.id)}/remove`}
        nameOf={({ title }) => title}
        form={(props) => <MilestoneForm projectId={project.id} canSeeMoney={access.money} {...props} />}
      >
        {(item, { edit, remove }) => {
          const isDone = item.status === 'selesai';
          const isRemovable = !isDone && item.sourceMilestoneId === null && item.sourceInstallmentId === null;
          return (
            <>
              <div className="cc-list-main">
                <p className="cc-list-title">{item.title}</p>
                <div className="cc-list-meta">
                  <span className={`cc-badge ${isDone ? 'cc-badge--published' : ''}`}>
                    {MILESTONE_STATUS_LABELS[item.status]}
                  </span>
                  {isDone && item.completedOn ? (
                    <span>{formatDate(item.completedOn)}</span>
                  ) : (
                    <Due date={item.dueOn} today={today} />
                  )}
                  {item.amount ? (
                    <span>
                      {formatRupiah(item.amount)}, ditagih {BILL_WHEN_LABELS[item.billWhen].toLowerCase()}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="cc-actions">
                {access.money ? <MilestoneInvoiceButton milestone={item} today={today} canCreate={canBill} /> : null}
                {access.edit ? (
                  <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setTurning(item)}>
                    {isDone ? 'Buka lagi' : 'Tandai selesai'}
                    <span className="cc-sr"> {item.title}</span>
                  </button>
                ) : null}
                {access.edit && !isDone ? (
                  <button type="button" className="cc-btn cc-btn--ghost" onClick={() => edit(item)}>
                    Ubah<span className="cc-sr"> {item.title}</span>
                  </button>
                ) : null}
                {access.delete && access.money && isRemovable ? (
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
        open={turning !== null}
        title={isUndo ? 'Buka lagi milestone' : 'Tandai selesai'}
        submitLabel={isUndo ? 'Buka lagi' : 'Tandai selesai'}
        mutation={{
          method: 'POST',
          url: `${itemUrl(project.id, 'milestones', turning?.id ?? '')}/${isUndo ? 'reopen' : 'complete'}`,
          body: { expectedRevision: turning?.revision },
        }}
        onClose={() => setTurning(null)}
        onDone={() => {
          setTurning(null);
          notify(isUndo ? 'Milestone dibuka lagi.' : 'Milestone selesai.');
        }}
      >
        <p className="cc-anywhere">
          <strong>{turning?.title}</strong>
        </p>
        <p>
          {isUndo
            ? 'Milestone ini kembali belum selesai. Tanggal selesainya dihapus.'
            : 'Milestone yang selesai tidak bisa diubah sampai dibuka lagi.'}
        </p>
      </ConfirmDialog>
    </>
  );
}

type Values = { title: string; dueOn: string; amount: string; billWhen: string };

const valuesOf = (item: MilestoneView): Values => ({
  title: item.title,
  dueOn: item.dueOn ?? '',
  amount: rupiahText(item.amount ?? null),
  billWhen: item.billWhen,
});

/** Without `finance:view` it neither shows nor sends anything that decides what is billed, or when. */
function MilestoneForm({
  projectId,
  canSeeMoney,
  item,
  onSaved,
  onCancel,
}: {
  projectId: string;
  canSeeMoney: boolean;
  item: MilestoneView | undefined;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const hasOpenDate = canSeeMoney || item?.billWhen !== 'tanggal';
  const form = useRecordForm<Values, unknown>({
    fields: {
      title: { label: 'Nama milestone' },
      dueOn: { label: 'Tanggal', show: formatDate },
      amount: { label: 'Nominal (Rp)' },
      billWhen: { label: 'Ditagih', show: labelOf(BILL_WHEN_LABELS) },
    },
    values: item ? valuesOf(item) : { title: '', dueOn: '', amount: '', billWhen: 'selesai' },
    ...itemForm(projectId, 'milestones', item, valuesOf),
    toBody: ({ title, dueOn, amount, billWhen }) => ({
      title,
      ...(hasOpenDate && { dueOn }),
      ...(canSeeMoney && { amount: rupiahValue(amount), billWhen }),
    }),
    onSaved,
  });
  return (
    <RecordFormView
      form={form}
      label={item ? 'Ubah milestone' : 'Tambah milestone'}
      submitLabel="Simpan milestone"
      onCancel={onCancel}
    >
      <TextField form={form} name="title" autoFocus inputProps={{ maxLength: 200 }} />
      {hasOpenDate ? (
        <TextField form={form} name="dueOn" type="date" optional={form.values.billWhen !== 'tanggal'} />
      ) : (
        <p className="cc-ss-muted">
          Tanggal milestone ini{item?.dueOn ? `, ${formatDate(item.dueOn)},` : ''} menentukan kapan ditagih, jadi hanya
          bisa diubah oleh pengguna dengan izin Finance.
        </p>
      )}
      {canSeeMoney ? (
        <>
          <TextField form={form} name="amount" optional inputProps={{ inputMode: 'numeric', className: 'cc-input cc-input--amount' }} />
          <SelectField form={form} name="billWhen" options={optionsOf(BILL_WHEN_LABELS)} />
        </>
      ) : null}
    </RecordFormView>
  );
}
