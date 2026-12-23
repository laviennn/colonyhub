'use client';

import type { ReactNode } from 'react';
import { randomUuid } from '@colonyhub/content/business';
import { RowField, useRowFocus } from '../shared';

/*
 * Lists in the forms of reports and portfolio. A form keeps a list as texts, so every row is the JSON of
 * its fields and an id that only the screen uses.
 */

type Row = Record<string, string> & { id: string };

export const toRows = (rows: readonly Record<string, string>[]): string[] =>
  rows.map((row) => JSON.stringify({ id: randomUuid(), ...row }));

export const fromRows = <T extends Record<string, string>>(texts: readonly string[]): T[] =>
  texts.map((text) => {
    const row = JSON.parse(text) as Partial<Row>;
    delete row.id;
    return row as unknown as T;
  });

/** Without the ids, which are new every time the list is read from the server. */
export const sameRows = (texts: readonly string[], others: readonly string[]) =>
  JSON.stringify(fromRows(texts)) === JSON.stringify(fromRows(others));

export type RowColumn = { name: string; label: string; max: number; isWide?: boolean };

export function ListRows({
  name,
  rowName,
  addLabel,
  columns,
  value,
  issues,
  max,
  onChange,
}: {
  /** Of the field in the form, and the start of the path in a message: `metrics.0.source`. */
  name: string;
  /** What one row is called, for example "Number". */
  rowName: string;
  addLabel: string;
  /** One column is a plain list of texts, whose path has no name: `nextSteps.0`. */
  columns: RowColumn[];
  value: string[];
  issues: Record<string, string>;
  max: number;
  onChange: (value: string[]) => void;
}) {
  const rows = value.map((text) => JSON.parse(text) as Row);
  const focus = useRowFocus<HTMLDivElement>(rows.map(({ id }) => id));
  const change = (id: string, field: string, text: string) =>
    onChange(rows.map((row) => JSON.stringify(row.id === id ? { ...row, [field]: text } : row)));
  const remove = (id: string) => {
    focus.focusNext(null);
    onChange(value.filter((_, index) => rows[index]!.id !== id));
  };
  const isPlain = columns.length === 1;
  const fieldOf = (row: Row, index: number, { name: field, label, max: length, isWide }: RowColumn): ReactNode => {
    const path = isPlain ? `${name}.${index}` : `${name}.${index}.${field}`;
    return (
      <RowField key={field} label={isPlain ? `${rowName} ${index + 1}` : label} isLabelHidden={isPlain} path={path} error={issues[path]}>
        {(control) =>
          isPlain || isWide ? (
            <textarea
              {...control}
              className="cc-textarea cc-row-text"
              rows={Math.max(1, Math.ceil(row[field]!.length / 70))}
              maxLength={length}
              value={row[field]}
              onChange={(event) => change(row.id, field, event.target.value)}
            />
          ) : (
            <input
              {...control}
              className="cc-input"
              autoComplete="off"
              maxLength={length}
              value={row[field]}
              onChange={(event) => change(row.id, field, event.target.value)}
            />
          )
        }
      </RowField>
    );
  };
  const removeButton = (id: string, index: number) => (
    <button type="button" className="cc-btn cc-btn--ghost" onClick={() => remove(id)}>
      Delete
      <span className="cc-sr">
        {' '}
        {rowName} {index + 1}
      </span>
    </button>
  );
  return (
    <div ref={focus.list} className="cc-stack cc-stack--tight">
      {issues[name] ? <p className="cc-ss-error">{issues[name]}</p> : null}
      {rows.map((row, index) =>
        isPlain ? (
          <div key={row.id} data-row={row.id} className="cc-text-row">
            {fieldOf(row, index, columns[0]!)}
            {removeButton(row.id, index)}
          </div>
        ) : (
          <fieldset key={row.id} data-row={row.id} className="cc-row-card">
            <legend>
              {rowName} {index + 1}
            </legend>
            <div className="cc-form-pair cc-form-pair--roomy">{columns.map((column) => fieldOf(row, index, column))}</div>
            {removeButton(row.id, index)}
          </fieldset>
        ),
      )}
      {rows.length < max ? (
        <button
          type="button"
          data-add
          className="cc-btn cc-btn--ghost cc-row-add"
          onClick={() => {
            const [added] = toRows([Object.fromEntries(columns.map((column) => [column.name, '']))]);
            focus.focusNext((JSON.parse(added!) as Row).id);
            onChange([...value, added!]);
          }}
        >
          + {addLabel}
        </button>
      ) : null}
    </div>
  );
}
