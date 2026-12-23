'use client';

import { periodOf, shiftPeriod, type Period } from '@colonyhub/content/business';
import {
  formatPeriod,
  labelOf,
  optionsOf,
  RecordFormView,
  SelectField,
  TextAreaField,
  TextField,
  useRecordForm,
  type Fields,
} from '../shared';
import { itemForm } from './items';
import { ItemSection } from './ItemSection';
import { CYCLE_STATUS_LABELS } from './labels';
import type { CycleView, ProjectAccess, ProjectView } from './types';

/** The months of a project that continues, the newest first. A month stays as a record, so none is removed. */
export function CycleList({
  detail: { project, cycles },
  today,
  access,
}: {
  detail: ProjectView;
  today: string;
  access: ProjectAccess;
}) {
  const taken = cycles.items.map(({ period }) => period);
  return (
    <ItemSection
      id="project-cycles"
      title="Monthly cycles"
      noun="cycle"
      items={cycles.items}
      limitReached={cycles.limitReached}
      empty="No monthly cycles yet."
      canAdd={access.create}
      nameOf={({ period }) => formatPeriod(period)}
      form={(props) => <CycleForm projectId={project.id} taken={taken} thisMonth={periodOf(today)} {...props} />}
    >
      {(item, { edit }) => (
        <>
          <div className="cc-list-main">
            <p className="cc-list-title">{formatPeriod(item.period)}</p>
            <p className="cc-anywhere">{item.focus || 'The focus of this month is not filled in yet.'}</p>
            <p className="cc-list-meta">
              <span className={`cc-badge ${item.status === 'selesai' ? 'cc-badge--published' : 'cc-badge--contacted'}`}>
                {CYCLE_STATUS_LABELS[item.status]}
              </span>
            </p>
            {item.summary ? <p className="cc-multiline">{item.summary}</p> : null}
          </div>
          {access.edit ? (
            <button type="button" className="cc-btn cc-btn--ghost" onClick={() => edit(item)}>
              Edit<span className="cc-sr"> cycle {formatPeriod(item.period)}</span>
            </button>
          ) : null}
        </>
      )}
    </ItemSection>
  );
}

type Values = { period: string; focus: string; status: string; summary: string };

const FIELDS: Fields<Values> = {
  period: { label: 'Month', show: (period) => formatPeriod(period as Period) },
  focus: { label: 'Fokus' },
  status: { label: 'Status', show: labelOf(CYCLE_STATUS_LABELS) },
  summary: { label: 'Summary' },
};

const valuesOf = ({ period, focus, status, summary }: CycleView): Values => ({
  period,
  focus,
  status,
  summary: summary ?? '',
});

function CycleForm({
  projectId,
  taken,
  thisMonth,
  item,
  onSaved,
  onCancel,
}: {
  projectId: string;
  taken: Period[];
  thisMonth: Period;
  item: CycleView | undefined;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const near = Array.from({ length: 19 }, (_, index) => shiftPeriod(thisMonth, index - 12));
  const free = near.filter((period) => period === item?.period || !taken.includes(period));
  const months = item && !free.includes(item.period) ? [item.period, ...free] : free;
  const form = useRecordForm<Values, unknown>({
    fields: FIELDS,
    values: item
      ? valuesOf(item)
      : { period: free.find((period) => period >= thisMonth) ?? '', focus: '', status: 'berjalan', summary: '' },
    ...itemForm(projectId, 'cycles', item, valuesOf),
    toBody: (values) => values,
    onSaved,
  });
  return (
    <RecordFormView form={form} label={item ? 'Edit cycle' : 'Add cycle'} submitLabel="Save cycle" onCancel={onCancel}>
      <SelectField form={form} name="period" options={months.map((period) => [period, formatPeriod(period)] as const)} />
      <TextField form={form} name="focus" autoFocus inputProps={{ maxLength: 300 }} />
      <SelectField form={form} name="status" options={optionsOf(CYCLE_STATUS_LABELS)} />
      <TextAreaField form={form} name="summary" optional rows={5} />
    </RecordFormView>
  );
}
