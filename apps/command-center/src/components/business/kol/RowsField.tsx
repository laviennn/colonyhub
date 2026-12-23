'use client';

import { useEffect, useId, useRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { RowField, usePanel } from '../shared';
import { packRow, unpackRow } from './rows';

type Column = {
  name: string;
  label: string;
  options?: readonly (readonly [value: string, text: string])[];
  input?: InputHTMLAttributes<HTMLInputElement>;
};

/** A list in a form, a card per row. Its value is as `rows.ts` packs it. */
export function RowsField({
  name,
  legend,
  rowLabel,
  hint,
  columns,
  max,
  rows,
  issues,
  newRow,
  onChange,
}: {
  name: string;
  legend: string;
  /** What one row is called: "akun" gives "+ Tambah akun" and "Hapus akun 1". */
  rowLabel: string;
  hint?: ReactNode;
  columns: readonly Column[];
  /** The limit of the server. */
  max: number;
  rows: string[];
  issues: Record<string, string>;
  newRow: readonly string[];
  onChange: (rows: string[]) => void;
}) {
  const id = useId();
  const panel = usePanel();
  const field = useRef<HTMLFieldSetElement>(null);
  const focusNext = useRef<'last' | 'add' | null>(null);

  // The row or button to go to exists only after the change is in the page.
  useEffect(() => {
    const cards = field.current?.querySelectorAll<HTMLElement>('[data-row]');
    if (focusNext.current === 'last') cards?.[cards.length - 1]?.querySelector<HTMLElement>('input, select')?.focus();
    if (focusNext.current === 'add') field.current?.querySelector<HTMLElement>('[data-add]')?.focus();
    focusNext.current = null;
  }, [rows.length]);
  const resize = (next: string[], focus: 'last' | 'add') => {
    focusNext.current = focus;
    // Adding and removing are no typing, but closing the panel must ask about them too.
    panel?.touch();
    onChange(next);
  };

  return (
    <fieldset ref={field} className="cc-choices cc-accounts" aria-describedby={hint ? `${id}-hint` : undefined}>
      <legend>
        {legend}
        <span className="cc-optional"> opsional</span>
      </legend>
      {hint ? (
        <p id={`${id}-hint`} className="cc-ss-muted">
          {hint}
        </p>
      ) : null}
      {rows.map((row, index) => {
        const texts = unpackRow(row);
        return (
          <fieldset key={index} data-row={index} className="cc-account-fields">
            <legend>
              <span className="cc-capital">{rowLabel}</span> {index + 1}
            </legend>
            <div className="cc-form-pair cc-form-pair--roomy">
              {columns.map((column, place) => {
                const path = `${name}.${index}.${column.name}`;
                const change = (text: string) =>
                  onChange(rows.map((other, i) => (i === index ? packRow(texts.map((old, p) => (p === place ? text : old))) : other)));
                return (
                  <RowField key={column.name} label={column.label} path={path} error={issues[path]}>
                    {(control) =>
                      column.options ? (
                        <select
                          className="cc-select"
                          {...control}
                          value={texts[place]}
                          onChange={(event) => change(event.target.value)}
                        >
                          {column.options.map(([value, text]) => (
                            <option key={value} value={value}>
                              {text}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          className="cc-input"
                          autoComplete="off"
                          {...column.input}
                          {...control}
                          value={texts[place]}
                          onChange={(event) => change(event.target.value)}
                        />
                      )
                    }
                  </RowField>
                );
              })}
            </div>
            <button
              type="button"
              className="cc-btn cc-btn--ghost cc-btn--sm"
              onClick={() => resize(rows.filter((_, i) => i !== index), 'add')}
            >
              Hapus {rowLabel} {index + 1}
            </button>
          </fieldset>
        );
      })}
      {issues[name] ? <p className="cc-ss-error">{issues[name]}</p> : null}
      {rows.length < max ? (
        <button type="button" data-add className="cc-btn cc-btn--ghost" onClick={() => resize([...rows, packRow(newRow)], 'last')}>
          + Tambah {rowLabel}
        </button>
      ) : null}
    </fieldset>
  );
}
