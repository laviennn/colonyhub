'use client';

import { SEARCH_MAX } from '@/lib/search-header';

export function SearchField({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="search"
      className="cc-input cc-toolbar-search"
      aria-label={label}
      placeholder={placeholder}
      maxLength={SEARCH_MAX}
      autoComplete="off"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function FilterSelect<T extends string>({
  label,
  all,
  options,
  value,
  onChange,
}: {
  label: string;
  /** The first choice, which filters nothing. */
  all: string;
  options: Record<T, string>;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select className="cc-select cc-toolbar-select" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{all}</option>
      {Object.entries<string>(options).map(([key, text]) => (
        <option key={key} value={key}>
          {text}
        </option>
      ))}
    </select>
  );
}
