'use client';

import { type ReactNode } from 'react';
import {
  ON_APPROVAL,
  parseRupiah,
  randomUuid,
  UNIT_SLUGS,
  type UnitSlug,
} from '@colonyhub/content/business';
import { optionsOf, RowField, rupiahText, UNIT_LABELS, useRowFocus } from '../shared';
import {
  changeRow,
  moneyOf,
  ON_DATE,
  packRows,
  removeMilestone,
  rowsOf,
  type EditorValues,
  type RowList,
  type RowOf,
} from './draft-form';
import { BILLING_LABELS, KIND_LABELS } from './labels';
import { PLACES, scopeRowName } from './problems';

/** The limits of the server, so that nobody types a row that cannot be saved. */
const MAX_ROWS: Record<RowList, number> = { scope: 100, exclusions: 100, lines: 100, milestones: 50, installments: 50 };

export type RowsProps = {
  values: EditorValues;
  issues: Record<string, string>;
  set: <K extends keyof EditorValues>(name: K, value: EditorValues[K]) => void;
};

/** One part of the editor. The heading takes the focus when a problem is about the part as a whole. */
export function EditorSection({
  part,
  issue,
  children,
}: {
  part: keyof typeof PLACES;
  issue?: string;
  children: ReactNode;
}) {
  return (
    <section className="cc-card cc-stack" aria-labelledby={`proposal-${part}`}>
      <h2 id={`proposal-${part}`} data-field={part} tabIndex={-1} className="cc-card-title">
        {PLACES[part]}
      </h2>
      {issue ? <p className="cc-ss-error">{issue}</p> : null}
      {children}
    </section>
  );
}

function useRows<L extends RowList>({ values, set }: RowsProps, list: L) {
  const rows = rowsOf(list, values[list]);
  const focus = useRowFocus<HTMLDivElement>(rows.map(({ id }) => id));
  return {
    ref: focus.list,
    rows,
    canAdd: rows.length < MAX_ROWS[list],
    change: (id: string, change: Partial<Record<keyof RowOf<L>, string>>) =>
      set(list, changeRow(values[list], id, change as Record<string, string>)),
    /** `at` puts it in the middle, for a list that is shown in groups. */
    add: (row: Omit<RowOf<L>, 'id'>, at = rows.length) => {
      const id = randomUuid();
      focus.focusNext(id);
      const [added] = packRows([{ id, ...row }]);
      set(list, [...values[list].slice(0, at), added!, ...values[list].slice(at)]);
    },
    remove: (id: string) => {
      focus.focusNext(null);
      set(
        list,
        values[list].filter((_, index) => rows[index]!.id !== id),
      );
    },
    focusNext: focus.focusNext,
  };
}

const AddButton = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <button type="button" data-add className="cc-btn cc-btn--ghost cc-row-add" onClick={onClick}>
    + {children}
  </button>
);

const RemoveButton = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <button type="button" className="cc-btn cc-btn--ghost cc-row-remove" onClick={onClick}>
    Hapus<span className="cc-sr"> {name}</span>
  </button>
);

/** One text per row, as high as the text needs. */
function TextRow({
  name,
  path,
  value,
  issues,
  before,
  onChange,
  onRemove,
}: {
  name: string;
  path: string;
  value: string;
  issues: Record<string, string>;
  before?: ReactNode;
  onChange: (text: string) => void;
  onRemove: () => void;
}) {
  return (
    <>
      {before}
      <RowField label={name} isLabelHidden path={path} error={issues[path]}>
        {(control) => (
          <textarea
            {...control}
            className="cc-textarea cc-row-text"
            rows={Math.max(1, Math.ceil(value.length / 70))}
            maxLength={500}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </RowField>
      <RemoveButton name={name} onClick={onRemove} />
    </>
  );
}

/** Per unit, because that is how a client reads it. */
export function ScopeRows(props: RowsProps) {
  const { values, issues } = props;
  const list = useRows(props, 'scope');
  const units = UNIT_SLUGS.filter((unit) => values.units.includes(unit) || list.rows.some((row) => row.unit === unit));
  const indexOf = (id: string) => list.rows.findIndex((row) => row.id === id);
  return (
    <EditorSection part="scope" issue={issues.scope}>
      {units.length === 0 ? <p className="cc-ss-muted">Pilih unit dulu lewat Ubah model atau unit.</p> : null}
      <div ref={list.ref} className="cc-stack">
        {units.map((unit) => {
          const isChosen = values.units.includes(unit);
          const own = list.rows.filter((row) => row.unit === unit);
          return (
            <div key={unit} role="group" aria-label={`Cakupan ${UNIT_LABELS[unit]}`} className="cc-stack cc-stack--tight">
              <h3 className="cc-section-title">
                {UNIT_LABELS[unit]}
                {isChosen ? null : <span className="cc-ss-error"> Unit ini tidak dipilih</span>}
              </h3>
              {own.map((row) => {
                const index = indexOf(row.id);
                const name = scopeRowName(list.rows, index);
                const unitPath = `scope.${index}.unit`;
                return (
                  <div key={row.id} data-row={row.id} className="cc-text-row">
                    <TextRow
                      name={name}
                      path={`scope.${index}.text`}
                      value={row.text}
                      issues={issues}
                      onChange={(text) => list.change(row.id, { text })}
                      onRemove={() => list.remove(row.id)}
                    />
                    {isChosen ? null : (
                      <RowField label="Pindahkan ke unit" path={unitPath} error={issues[unitPath]}>
                        {(control) => (
                          <select
                            {...control}
                            className="cc-select"
                            value={row.unit}
                            onChange={(event) => list.change(row.id, { unit: event.target.value })}
                          >
                            {optionsOf(UNIT_LABELS)
                              .filter(([value]) => value === row.unit || values.units.includes(value))
                              .map(([value, text]) => (
                                <option key={value} value={value}>
                                  {text}
                                </option>
                              ))}
                          </select>
                        )}
                      </RowField>
                    )}
                  </div>
                );
              })}
              {isChosen && list.canAdd ? (
                <AddButton
                  onClick={() => {
                    const last = own.at(-1);
                    list.add({ unit, text: '' }, last ? indexOf(last.id) + 1 : undefined);
                  }}
                >
                  Tambah cakupan {UNIT_LABELS[unit]}
                </AddButton>
              ) : null}
            </div>
          );
        })}
      </div>
    </EditorSection>
  );
}

export function ExclusionRows(props: RowsProps) {
  const { issues } = props;
  const list = useRows(props, 'exclusions');
  return (
    <EditorSection part="exclusions" issue={issues.exclusions}>
      <div ref={list.ref} className="cc-stack cc-stack--tight">
        {list.rows.map((row, index) => (
          <div key={row.id} data-row={row.id} className="cc-text-row">
            <TextRow
              name={`Tidak termasuk ${index + 1}`}
              path={`exclusions.${index}.text`}
              value={row.text}
              issues={issues}
              onChange={(text) => list.change(row.id, { text })}
              onRemove={() => list.remove(row.id)}
            />
          </div>
        ))}
        {list.canAdd ? <AddButton onClick={() => list.add({ text: '' })}>Tambah yang tidak termasuk</AddButton> : null}
      </div>
    </EditorSection>
  );
}

type Options = readonly (readonly [value: string, text: string])[];

/** The fields of one row, by the name the server uses. */
function rowFields(prefix: string, issues: Record<string, string>) {
  const at = (name: string) => ({ path: `${prefix}.${name}`, error: issues[`${prefix}.${name}`] });
  return {
    text: (name: string, label: string, value: string, maxLength: number, onChange: (value: string) => void) => (
      <RowField label={label} {...at(name)}>
        {(control) => (
          <input
            {...control}
            className="cc-input"
            autoComplete="off"
            maxLength={maxLength}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </RowField>
    ),
    amount: (label: string, value: string, onChange: (value: string) => void) => (
      <RowField label={`${label} (Rp)`} {...at('amount')}>
        {(control) => (
          <input
            {...control}
            className="cc-input cc-input--amount"
            autoComplete="off"
            inputMode="numeric"
            maxLength={20}
            placeholder="0"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            // Written as it will be stored, so a zero too many is easy to see.
            onBlur={() => {
              const amount = parseRupiah(value);
              if (amount !== null && rupiahText(amount) !== value) onChange(rupiahText(amount));
            }}
          />
        )}
      </RowField>
    ),
    date: (name: string, label: string, value: string, onChange: (value: string) => void) => (
      <RowField label={label} {...at(name)}>
        {(control) => (
          <input
            {...control}
            type="date"
            className="cc-input"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </RowField>
    ),
    select: (name: string, label: string, options: Options, value: string, onChange: (value: string) => void) => (
      <RowField label={label} {...at(name)}>
        {(control) => (
          <select {...control} className="cc-select" value={value} onChange={(event) => onChange(event.target.value)}>
            {options.map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        )}
      </RowField>
    ),
  };
}

function RowCard({
  id,
  name,
  onRemove,
  children,
}: {
  id: string;
  name: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <fieldset data-row={id} className="cc-row-card">
      <legend>{name}</legend>
      <div className="cc-row-fields">{children}</div>
      <RemoveButton name={name} onClick={onRemove} />
    </fieldset>
  );
}

export function PriceRows(props: RowsProps) {
  const { values, issues, set } = props;
  const list = useRows(props, 'lines');
  const unitOptions = (current: string): Options => [
    ['', 'Tanpa unit'],
    ...optionsOf(UNIT_LABELS).filter(([unit]) => unit === current || values.units.includes(unit)),
  ];
  return (
    <EditorSection part="lines" issue={issues.lines}>
      <p className="cc-ss-muted">
        Baris Rp0 boleh, misalnya untuk konsultasi. Titipan adalah uang klien yang diteruskan, misalnya anggaran iklan.
      </p>
      <div ref={list.ref} className="cc-stack">
        {list.rows.map((row, index) => {
          const field = rowFields(`lines.${index}`, issues);
          return (
            <RowCard key={row.id} id={row.id} name={`Harga ${index + 1}`} onRemove={() => list.remove(row.id)}>
              {field.text('description', 'Uraian', row.description, 300, (description) => list.change(row.id, { description }))}
              {field.amount('Nominal', row.amount, (amount) => list.change(row.id, { amount }))}
              {field.select('unit', 'Unit', unitOptions(row.unit), row.unit, (unit) => list.change(row.id, { unit }))}
              {field.select('kind', 'Jenis', optionsOf(KIND_LABELS), row.kind, (kind) => list.change(row.id, { kind }))}
              {field.select('billing', 'Penagihan', optionsOf(BILLING_LABELS), row.billing, (billing) => {
                list.change(row.id, { billing });
                // Its terms are needed then, so show them at once.
                if (billing === 'bulanan') set('monthly', true);
              })}
            </RowCard>
          );
        })}
        {list.canAdd ? (
          <AddButton
            onClick={() =>
              list.add({
                unit: values.units.length === 1 ? (values.units[0] as UnitSlug) : '',
                kind: 'jasa',
                billing: 'sekali',
                description: '',
                amount: '',
              })
            }
          >
            Tambah harga
          </AddButton>
        ) : null}
      </div>
    </EditorSection>
  );
}

export function MilestoneRows({ onReleased, ...props }: RowsProps & { onReleased: (labels: string[]) => void }) {
  const { values, issues, set } = props;
  const list = useRows(props, 'milestones');
  return (
    <EditorSection part="milestones" issue={issues.milestones}>
      <p className="cc-ss-muted">Tahap pekerjaan yang bisa dipakai untuk menagih termin.</p>
      <div ref={list.ref} className="cc-stack">
        {list.rows.map((row, index) => {
          const field = rowFields(`milestones.${index}`, issues);
          return (
            <RowCard
              key={row.id}
              id={row.id}
              name={`Milestone ${index + 1}`}
              onRemove={() => {
                const { milestones, installments, released } = removeMilestone(values, row.id);
                list.focusNext(null);
                set('milestones', milestones);
                set('installments', installments);
                onReleased(released);
              }}
            >
              {field.text('title', 'Nama', row.title, 200, (title) => list.change(row.id, { title }))}
              {field.date('dueOn', 'Target tanggal (opsional)', row.dueOn, (dueOn) => list.change(row.id, { dueOn }))}
            </RowCard>
          );
        })}
        {list.canAdd ? (
          <AddButton onClick={() => list.add({ title: '', dueOn: '' })}>Tambah milestone</AddButton>
        ) : null}
      </div>
    </EditorSection>
  );
}

export function InstallmentRows(props: RowsProps) {
  const { values, issues } = props;
  const list = useRows(props, 'installments');
  const moments: Options = [
    ['', ON_APPROVAL.id],
    ...rowsOf('milestones', values.milestones).map(({ id, title }, index) => [id, title || `Milestone ${index + 1}`] as const),
    [ON_DATE, 'Tanggal tertentu'],
  ];
  return (
    <EditorSection part="installments" issue={issues.installments}>
      <p className="cc-ss-muted">Jumlah semua termin harus sama dengan total sekali bayar. Biaya bulanan ditagih terpisah.</p>
      <div ref={list.ref} className="cc-stack">
        {list.rows.map((row, index) => {
          const field = rowFields(`installments.${index}`, issues);
          return (
            <RowCard key={row.id} id={row.id} name={`Termin ${index + 1}`} onRemove={() => list.remove(row.id)}>
              {field.text('label', 'Nama', row.label, 200, (label) => list.change(row.id, { label }))}
              {field.amount('Nominal', row.amount, (amount) => list.change(row.id, { amount }))}
              {field.select('milestoneId', 'Ditagih saat', moments, row.when, (when) => list.change(row.id, { when }))}
              {row.when === ON_DATE
                ? field.date('dueOn', 'Tanggal', row.dueOn, (dueOn) => list.change(row.id, { dueOn }))
                : null}
            </RowCard>
          );
        })}
        {list.canAdd ? (
          <AddButton
            onClick={() => {
              // What is left is the usual amount of the last installment.
              const { left } = moneyOf(values);
              list.add({ label: '', amount: left > 0 ? rupiahText(left) : '', when: '', dueOn: '' });
            }}
          >
            Tambah termin
          </AddButton>
        ) : null}
      </div>
    </EditorSection>
  );
}
