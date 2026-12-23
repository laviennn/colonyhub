'use client';

import { useId, type HTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import type { FormValues } from './merge-latest';
import type { RecordForm } from './use-record-form';

type NameOf<V, Kind> = { [K in keyof V]: V[K] extends Kind ? K : never }[keyof V] & string;

type FieldProps<V extends FormValues, Kind> = {
  form: RecordForm<V>;
  name: NameOf<V, Kind>;
  hint?: ReactNode;
  /** Adds "opsional" to the label. Every other field must be filled in. */
  optional?: boolean;
  /** Gets the focus when a panel opens. */
  autoFocus?: boolean;
};

type ControlProps = Pick<HTMLAttributes<HTMLElement>, 'id' | 'aria-describedby' | 'aria-invalid'> & {
  'aria-required'?: true;
  'data-autofocus'?: true;
  /** The path of the field as the server writes it, to find it again. */
  'data-field'?: string;
};

function fieldParts<V extends FormValues>(props: FieldProps<V, unknown>, id: string) {
  const { form, name, hint, optional, autoFocus } = props;
  const error = form.issues[name];
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ');
  const control: ControlProps = {
    id,
    'aria-describedby': describedBy || undefined,
    'aria-invalid': error ? true : undefined,
    'aria-required': optional ? undefined : true,
    'data-autofocus': autoFocus || undefined,
    'data-field': name,
  };
  const label = (
    <>
      {form.fields[name]!.label}
      {optional ? <span className="cc-optional"> opsional</span> : null}
    </>
  );
  const notes = (
    <>
      {hint ? (
        <p id={`${id}-hint`} className="cc-ss-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="cc-ss-error">
          {error}
        </p>
      ) : null}
    </>
  );
  return { control, label, notes };
}

/** One field of a row in a list, for lists that a form holds as one value. `path` leads to it: `lines.0.unit`. */
export function RowField({
  label,
  isLabelHidden = false,
  path,
  error,
  children,
}: {
  label: string;
  /** When what is around it already says it to the eye. */
  isLabelHidden?: boolean;
  path: string;
  error?: string;
  children: (control: ControlProps) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="cc-field">
      <label htmlFor={id} className={isLabelHidden ? 'cc-sr' : undefined}>
        {label}
      </label>
      {children({
        id,
        'data-field': path,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error ? `${id}-error` : undefined,
      })}
      {error ? (
        <p id={`${id}-error`} className="cc-ss-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function TextField<V extends FormValues>({
  type = 'text',
  inputProps,
  ...props
}: FieldProps<V, string> & {
  type?: 'text' | 'date' | 'time' | 'url' | 'email' | 'tel';
  inputProps?: InputHTMLAttributes<HTMLInputElement>;
}) {
  const { control, label, notes } = fieldParts(props, useId());
  const { form, name } = props;
  return (
    <div className="cc-field">
      <label htmlFor={control.id}>{label}</label>
      <input
        type={type}
        className="cc-input"
        autoComplete="off"
        {...inputProps}
        {...control}
        value={form.values[name] as string}
        onChange={(event) => form.set(name, event.target.value)}
      />
      {notes}
    </div>
  );
}

export function TextAreaField<V extends FormValues>({ rows = 3, ...props }: FieldProps<V, string> & { rows?: number }) {
  const { control, label, notes } = fieldParts(props, useId());
  const { form, name } = props;
  return (
    <div className="cc-field">
      <label htmlFor={control.id}>{label}</label>
      <textarea
        className="cc-textarea"
        rows={rows}
        {...control}
        value={form.values[name] as string}
        onChange={(event) => form.set(name, event.target.value)}
      />
      {notes}
    </div>
  );
}

export function SelectField<V extends FormValues>({
  options,
  empty,
  ...props
}: FieldProps<V, string> & {
  options: readonly (readonly [value: string, text: string])[];
  /** The text of an empty first choice. */
  empty?: string;
}) {
  const { control, label, notes } = fieldParts(props, useId());
  const { form, name } = props;
  return (
    <div className="cc-field">
      <label htmlFor={control.id}>{label}</label>
      <select
        className="cc-select"
        {...control}
        value={form.values[name] as string}
        onChange={(event) => form.set(name, event.target.value)}
      >
        {empty === undefined ? null : <option value="">{empty}</option>}
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
      {notes}
    </div>
  );
}

export function CheckField<V extends FormValues>({ disabled, ...props }: FieldProps<V, boolean> & { disabled?: boolean }) {
  const { control, notes } = fieldParts({ ...props, optional: true }, useId());
  const { form, name } = props;
  return (
    <div className="cc-field">
      <span className="cc-ss-radio">
        <input
          type="checkbox"
          {...control}
          disabled={disabled}
          checked={form.values[name] as boolean}
          onChange={(event) => form.set(name, event.target.checked)}
        />
        <label htmlFor={control.id}>{form.fields[name]!.label}</label>
      </span>
      {notes}
    </div>
  );
}

/** All choices at once, to pick with one tap: one of them, or several when the value is a list. */
export function Choices<T extends string | string[]>({
  legend,
  options,
  value,
  onChange,
  layout = 'chips',
  control = {},
  notes,
}: {
  legend: ReactNode;
  options: readonly (readonly [value: string, text: string])[];
  value: T;
  onChange: (value: T) => void;
  layout?: 'chips' | 'list';
  control?: Partial<ControlProps>;
  notes?: ReactNode;
}) {
  const name = useId();
  const isMultiple = Array.isArray(value);
  const isChecked = (option: string) => (isMultiple ? value.includes(option) : value === option);
  // A radio group is one stop for Tab: its checked option, or the first.
  const focusOn = isMultiple ? options[0]?.[0] : (options.find(([option]) => isChecked(option)) ?? options[0])?.[0];
  return (
    <fieldset
      className="cc-choices"
      role={isMultiple ? 'group' : 'radiogroup'}
      aria-describedby={control['aria-describedby']}
      aria-required={isMultiple ? undefined : control['aria-required']}
    >
      <legend>{legend}</legend>
      <div className={`cc-choice-${layout}`}>
        {options.map(([option, text]) => (
          <label key={option} className="cc-choice">
            <input
              type={isMultiple ? 'checkbox' : 'radio'}
              name={name}
              value={option}
              checked={isChecked(option)}
              aria-invalid={control['aria-invalid']}
              data-autofocus={(option === focusOn && control['data-autofocus']) || undefined}
              data-field={option === focusOn ? control['data-field'] : undefined}
              onChange={() => {
                if (!isMultiple) return onChange(option as T);
                const others = value.filter((chosen) => chosen !== option);
                onChange((isChecked(option) ? others : [...others, option]) as T);
              }}
            />
            <span>{text}</span>
          </label>
        ))}
      </div>
      {notes}
    </fieldset>
  );
}

export function ChoiceField<V extends FormValues>({
  options,
  layout,
  ...props
}: FieldProps<V, string | string[]> & {
  options: readonly (readonly [value: string, text: string])[];
  layout?: 'chips' | 'list';
}) {
  const { control, label, notes } = fieldParts(props, useId());
  const { form, name } = props;
  return (
    <Choices
      legend={label}
      options={options}
      layout={layout}
      control={control}
      notes={notes}
      value={form.values[name] as string | string[]}
      onChange={(value) => form.set(name, value)}
    />
  );
}
