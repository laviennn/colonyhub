'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import type { FormValue, FormValues } from './merge-latest';
import { usePanel } from './SidePanel';
import { RefusalAlert } from './states';
import type { Fields, RecordForm } from './use-record-form';

/**
 * The frame of every form: messages above the fields, the buttons below. After a refusal the focus goes
 * to the first field with a problem, or to the message when no field is to blame.
 */
export function RecordFormView<V extends FormValues>({
  form,
  label,
  submitLabel,
  onCancel,
  cancelLabel = 'Batal',
  note,
  actions,
  children,
}: {
  form: RecordForm<V>;
  /** The accessible name of the form. */
  label: string;
  submitLabel: string;
  onCancel?: () => void;
  cancelLabel?: string;
  /** Next to the buttons: how things stand. */
  note?: ReactNode;
  /** More buttons, after the one that saves. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const element = useRef<HTMLFormElement>(null);
  const messages = useRef<HTMLDivElement>(null);
  const { refusal, conflict, failures } = form;
  const panel = usePanel();

  // A form that takes the place of something else inside an open panel. SidePanel does it for new panels.
  useEffect(() => {
    element.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, []);

  useEffect(() => {
    if (failures === 0) return;
    const field = element.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    (field ?? messages.current)?.focus();
  }, [failures]);

  // Issues of fields this form does not show would otherwise go unseen.
  const others = Object.entries(form.issues).filter(
    ([name]) => !(name in form.fields) && !(name.split('.')[0]! in form.fields),
  );
  return (
    <form
      ref={element}
      noValidate
      aria-label={label}
      aria-busy={form.busy}
      className="cc-form"
      onSubmit={(event) => {
        event.preventDefault();
        void form.submit();
      }}
    >
      <div ref={messages} tabIndex={-1} className="cc-form-messages">
        {conflict ? <ConflictNotice form={form} /> : null}
        {refusal ? <RefusalAlert refusal={refusal} /> : null}
        {others.length > 0 ? (
          <ul className="cc-ss-error">
            {others.map(([name, message]) => (
              <li key={name}>{message}</li>
            ))}
          </ul>
        ) : null}
      </div>
      {children}
      <div className="cc-actions cc-form-actions">
        {note}
        {/* aria-disabled keeps the focus here while the form is on its way. */}
        <button type="submit" className="cc-btn cc-btn--navy" aria-disabled={form.busy}>
          {form.busy ? 'Menyimpan…' : submitLabel}
        </button>
        {onCancel ? (
          <button
            type="button"
            className="cc-btn cc-btn--ghost"
            aria-disabled={form.busy}
            onClick={() => {
              if (form.busy) return;
              // What was typed is dropped on purpose, so the panel has nothing left to ask about.
              panel?.clean();
              onCancel();
            }}
          >
            {cancelLabel}
          </button>
        ) : null}
        {actions}
      </div>
    </form>
  );
}

function showValue<V extends FormValues>(fields: Fields<V>, name: string, value: FormValue): string {
  const show = fields[name]?.show ?? ((text: string) => text);
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak';
  const text = Array.isArray(value) ? value.map(show).join(', ') : value && show(value);
  return text || '(kosong)';
}

/** Of a long list only the rows that the other version does not have. */
function showDifference<V extends FormValues>(fields: Fields<V>, name: string, value: FormValue, other: FormValue | null): string {
  if (!fields[name]?.isLong || !Array.isArray(value)) return showValue(fields, name, value);
  if (!Array.isArray(other)) return `${value.length} baris`;
  const own = value.filter((row) => !other.includes(row));
  return own.length > 0 ? showValue(fields, name, own) : '(tidak ada baris yang hanya ada di sini)';
}

/** What someone else stored next to what the user typed. The form already holds the merged values. */
function ConflictNotice<V extends FormValues>({ form }: { form: RecordForm<V> }) {
  const differences = form.conflict?.differences ?? [];
  const hasKept = differences.some(({ kept }) => kept !== null);
  return (
    <div role="alert" className="cc-alert cc-alert--error cc-conflict">
      <p>
        <strong>Data ini baru saja diubah orang lain dan isian Anda belum tersimpan.</strong>{' '}
        {hasKept
          ? 'Isian Anda tetap ada di formulir. Simpan lagi untuk memakainya, atau pakai nilai terbaru.'
          : 'Formulir ini sekarang memuat nilai terbaru. Periksa, lalu simpan lagi.'}
      </p>
      {differences.length > 0 ? (
        <dl className="cc-conflict-list">
          {differences.map(({ name, latest, kept }) => (
            <div key={name}>
              <dt>{form.fields[name]?.label ?? name}</dt>
              <dd>
                <span>Tersimpan sekarang:</span> {showDifference(form.fields, name, latest, kept)}
              </dd>
              {kept !== null ? (
                <dd>
                  <span>Isian Anda:</span> {showDifference(form.fields, name, kept, latest)}
                </dd>
              ) : null}
            </div>
          ))}
        </dl>
      ) : null}
      {hasKept ? (
        <button type="button" className="cc-btn cc-btn--ghost cc-btn--sm" onClick={form.takeLatest}>
          Pakai nilai terbaru
        </button>
      ) : null}
    </div>
  );
}
