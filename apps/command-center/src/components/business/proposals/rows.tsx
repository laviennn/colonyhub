'use client';

import { useState, type ReactNode } from 'react';
import {
  ON_APPROVAL,
  parseRupiah,
  randomUuid,
} from '@colonyhub/content/business';
import { optionsOf, RowField, rupiahText, UNIT_LABELS, useRowFocus } from '../shared';
import { ConfirmDialog } from './ConfirmDialog';
import {
  changeRow,
  moneyOf,
  moveRow,
  ON_DATE,
  packRows,
  removeHeading,
  removeMilestone,
  rowsOf,
  type EditorValues,
  type RowList,
  type RowOf,
} from './draft-form';
import { BILLING_LABELS, KIND_LABELS } from './labels';
import { headingName, PLACES, scopeRowName } from './problems';

/** The limits of the server, so that nobody types a row that cannot be saved. */
const MAX_ROWS: Record<RowList, number> = {
  headings: 50,
  scope: 100,
  exclusions: 100,
  lines: 100,
  milestones: 50,
  installments: 50,
};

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
    add: (row: Omit<RowOf<L>, 'id'>) => {
      const id = randomUuid();
      focus.focusNext(id);
      set(list, [...values[list], ...packRows([{ id, ...row }])]);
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
    Delete<span className="cc-sr"> {name}</span>
  </button>
);

/** One text per row, as high as the text needs. */
function TextRow({
  name,
  path,
  value,
  issues,
  tools,
  onChange,
  onRemove,
}: {
  name: string;
  path: string;
  value: string;
  issues: Record<string, string>;
  tools?: ReactNode;
  onChange: (text: string) => void;
  onRemove: () => void;
}) {
  return (
    <>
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
      <span className="cc-row-tools-end">
        {tools}
        <RemoveButton name={name} onClick={onRemove} />
      </span>
    </>
  );
}

const MoveButtons = ({ name, isFirst, isLast, onMove }: { name: string; isFirst: boolean; isLast: boolean; onMove: (step: -1 | 1) => void }) =>
  ([-1, 1] as const).map((step) => {
    const isEnd = step === -1 ? isFirst : isLast;
    return (
      <button
        key={step}
        type="button"
        className="cc-btn cc-btn--ghost cc-row-move"
        aria-disabled={isEnd}
        onClick={({ currentTarget }) => {
          if (isEnd) return;
          onMove(step);
          // Moving it in the page can take the focus away.
          requestAnimationFrame(() => currentTarget.focus());
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d={step === -1 ? 'M3.5 10 8 5.5l4.5 4.5' : 'M3.5 6 8 10.5 12.5 6'} />
        </svg>
        <span className="cc-sr">
          Move {name} {step === -1 ? 'up' : 'down'}
        </span>
      </button>
    );
  });

/** Headings with the work under them. The headings are free; a unit is only for colonyhub. */
export function ScopeRows({ onFill, ...props }: RowsProps & { onFill: () => void }) {
  const { values, issues, set } = props;
  const headings = useRows(props, 'headings');
  const list = useRows(props, 'scope');
  const [removing, setRemoving] = useState<string | null>(null);
  const scope = { headings: headings.rows, scope: list.rows };

  const remove = (id: string) => {
    const left = removeHeading(values, id);
    headings.focusNext(null);
    set('headings', left.headings);
    set('scope', left.scope);
  };
  const add = () => {
    const id = randomUuid();
    headings.focusNext(id);
    set('headings', [...values.headings, ...packRows([{ id, title: '', unit: '' }])]);
    if (list.canAdd) set('scope', [...values.scope, ...packRows([{ id: randomUuid(), headingId: id, text: '' }])]);
  };

  return (
    <EditorSection part="scope" issue={issues.scope}>
      <p className="cc-ss-muted">
        Write your own headings. A unit is optional: it sorts the work and income in the Command Center, and the client does not see it.
      </p>
      <div ref={headings.ref} className="cc-stack">
        <div ref={list.ref} className="cc-stack">
          {headings.rows.map((heading, place) => {
            const name = headingName(headings.rows, place);
            const field = rowFields(`headings.${place}`, issues);
            const own = list.rows.filter(({ headingId }) => headingId === heading.id);
            return (
              <div key={heading.id} data-row={heading.id} role="group" aria-label={`Scope ${name}`} className="cc-row-card">
                <div className="cc-row-fields">
                  {field.text('title', 'Heading', heading.title, 200, (title) => headings.change(heading.id, { title }))}
                  {field.select('unit', 'Unit (optional)', UNIT_OPTIONS, heading.unit, (unit) => headings.change(heading.id, { unit }))}
                </div>
                <div className="cc-stack cc-stack--tight">
                  {own.map((row, position) => {
                    const index = list.rows.indexOf(row);
                    const rowName = scopeRowName(scope, index);
                    return (
                      <div key={row.id} data-row={row.id} className="cc-text-row cc-text-row--movable">
                        <TextRow
                          name={rowName}
                          path={`scope.${index}.text`}
                          value={row.text}
                          issues={issues}
                          onChange={(text) => list.change(row.id, { text })}
                          onRemove={() => list.remove(row.id)}
                          tools={
                            <MoveButtons
                              name={rowName}
                              isFirst={position === 0}
                              isLast={position === own.length - 1}
                              onMove={(step) => set('scope', moveRow(values.scope, row.id, step, 'headingId'))}
                            />
                          }
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="cc-row-tools">
                  {list.canAdd ? (
                    <AddButton onClick={() => list.add({ headingId: heading.id, text: '' })}>
                      Add row<span className="cc-sr"> to {name}</span>
                    </AddButton>
                  ) : null}
                  <span className="cc-row-tools-end">
                    <MoveButtons
                      name={name}
                      isFirst={place === 0}
                      isLast={place === headings.rows.length - 1}
                      onMove={(step) => set('headings', moveRow(values.headings, heading.id, step))}
                    />
                    <button
                      type="button"
                      className="cc-btn cc-btn--ghost"
                      onClick={() => (own.some(({ text }) => text.trim()) ? setRemoving(heading.id) : remove(heading.id))}
                    >
                      Delete heading<span className="cc-sr"> {name}</span>
                    </button>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="cc-row-tools">
          {headings.canAdd ? <AddButton onClick={add}>Add heading</AddButton> : null}
          <button type="button" className="cc-btn cc-btn--ghost" onClick={onFill}>
            Fill from colonyhub units
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={removing !== null}
        title="Delete heading"
        submitLabel="Delete heading"
        isDanger
        onClose={() => setRemoving(null)}
        onDone={() => {
          remove(removing!);
          setRemoving(null);
        }}
      >
        <p>The rows under this heading are deleted too.</p>
      </ConfirmDialog>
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
              name={`Not included ${index + 1}`}
              path={`exclusions.${index}.text`}
              value={row.text}
              issues={issues}
              onChange={(text) => list.change(row.id, { text })}
              onRemove={() => list.remove(row.id)}
            />
          </div>
        ))}
        {list.canAdd ? <AddButton onClick={() => list.add({ text: '' })}>Add an exclusion</AddButton> : null}
      </div>
    </EditorSection>
  );
}

type Options = readonly (readonly [value: string, text: string])[];
const UNIT_OPTIONS: Options = [['', 'No unit'], ...optionsOf(UNIT_LABELS)];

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
  const { issues, set } = props;
  const list = useRows(props, 'lines');
  return (
    <EditorSection part="lines" issue={issues.lines}>
      <p className="cc-ss-muted">
        A row of Rp0 is fine, for example for a consultation. Pass-through is client money that is passed on, for example an ad budget.
      </p>
      <div ref={list.ref} className="cc-stack">
        {list.rows.map((row, index) => {
          const field = rowFields(`lines.${index}`, issues);
          return (
            <RowCard key={row.id} id={row.id} name={`Price ${index + 1}`} onRemove={() => list.remove(row.id)}>
              {field.text('description', 'Description', row.description, 300, (description) => list.change(row.id, { description }))}
              {field.amount('Amount', row.amount, (amount) => list.change(row.id, { amount }))}
              {field.select('unit', 'Unit (optional)', UNIT_OPTIONS, row.unit, (unit) => list.change(row.id, { unit }))}
              {field.select('kind', 'Type', optionsOf(KIND_LABELS), row.kind, (kind) => list.change(row.id, { kind }))}
              {field.select('billing', 'Billing', optionsOf(BILLING_LABELS), row.billing, (billing) => {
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
                unit: '',
                kind: 'jasa',
                billing: 'sekali',
                description: '',
                amount: '',
              })
            }
          >
            Add price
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
      <p className="cc-ss-muted">Stages of the work that installments can be billed on.</p>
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
              {field.text('title', 'Name', row.title, 200, (title) => list.change(row.id, { title }))}
              {field.date('dueOn', 'Target date (optional)', row.dueOn, (dueOn) => list.change(row.id, { dueOn }))}
            </RowCard>
          );
        })}
        {list.canAdd ? (
          <AddButton onClick={() => list.add({ title: '', dueOn: '' })}>Add milestone</AddButton>
        ) : null}
      </div>
    </EditorSection>
  );
}

export function InstallmentRows(props: RowsProps) {
  const { values, issues } = props;
  const list = useRows(props, 'installments');
  const moments: Options = [
    ['', ON_APPROVAL.en],
    ...rowsOf('milestones', values.milestones).map(({ id, title }, index) => [id, title || `Milestone ${index + 1}`] as const),
    [ON_DATE, 'A set date'],
  ];
  return (
    <EditorSection part="installments" issue={issues.installments}>
      <p className="cc-ss-muted">All installments must add up to the one-time total. Monthly costs are billed separately.</p>
      <div ref={list.ref} className="cc-stack">
        {list.rows.map((row, index) => {
          const field = rowFields(`installments.${index}`, issues);
          return (
            <RowCard key={row.id} id={row.id} name={`Installment ${index + 1}`} onRemove={() => list.remove(row.id)}>
              {field.text('label', 'Name', row.label, 200, (label) => list.change(row.id, { label }))}
              {field.amount('Amount', row.amount, (amount) => list.change(row.id, { amount }))}
              {field.select('milestoneId', 'Billed when', moments, row.when, (when) => list.change(row.id, { when }))}
              {row.when === ON_DATE
                ? field.date('dueOn', 'Date', row.dueOn, (dueOn) => list.change(row.id, { dueOn }))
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
            Add installment
          </AddButton>
        ) : null}
      </div>
    </EditorSection>
  );
}
