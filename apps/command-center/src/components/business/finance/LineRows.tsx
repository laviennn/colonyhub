'use client';

import { formatRupiah, randomUuid } from '@colonyhub/content/business';
import { optionsOf, RowField, UNIT_LABELS, useRowFocus } from '../shared';
import { LINE_KIND_LABELS } from './labels';
import { changeLine, EMPTY_LINE, readLines, totalsOfLines, type LineRow } from './lines';
import { readingOf } from './parts';

const MAX_LINES = 100;

/** What is billed, for an invoice and for every month of a retainer. */
export function LineRows({
  value,
  issues,
  onChange,
}: {
  value: string[];
  issues: Record<string, string>;
  onChange: (value: string[]) => void;
}) {
  const rows = readLines(value);
  const { list, focusNext } = useRowFocus<HTMLDivElement>(rows.map(({ id }) => id));
  const totals = totalsOfLines(value);
  return (
    <div ref={list} className="cc-stack">
      <p className="cc-ss-muted">
        Jasa dihitung sebagai pemasukan colonyhub. Budget klien (titipan) adalah uang yang diteruskan, misalnya untuk
        iklan, dan tidak pernah dihitung sebagai pemasukan.
      </p>
      {issues.lines ? <p className="cc-ss-error">{issues.lines}</p> : null}
      {rows.map((row, index) => {
        const name = `Baris ${index + 1}`;
        const at = (field: keyof LineRow) => ({ path: `lines.${index}.${field}`, error: issues[`lines.${index}.${field}`] });
        const set = (change: Partial<LineRow>) => onChange(changeLine(value, row.id, change));
        const amount = (field: 'unitPrice' | 'discount', label: string) => (
          <RowField label={`${label} (Rp)`} {...at(field)}>
            {(control) => (
              <>
                <input
                  {...control}
                  className="cc-input cc-input--amount"
                  autoComplete="off"
                  inputMode="numeric"
                  maxLength={20}
                  placeholder="0"
                  value={row[field]}
                  onChange={(event) => set({ [field]: event.target.value })}
                />
                {row[field].trim() && !at(field).error ? <p className="cc-ss-muted">{readingOf(row[field])}</p> : null}
              </>
            )}
          </RowField>
        );
        return (
          <fieldset key={row.id} data-row={row.id} className="cc-row-card">
            <legend>{name}</legend>
            <div className="cc-row-fields cc-fin-line">
              <RowField label="Uraian" {...at('description')}>
                {(control) => (
                  <input
                    {...control}
                    className="cc-input"
                    autoComplete="off"
                    maxLength={600}
                    value={row.description}
                    onChange={(event) => set({ description: event.target.value })}
                  />
                )}
              </RowField>
              <RowField label="Jenis" {...at('kind')}>
                {(control) => (
                  <select
                    {...control}
                    className="cc-select"
                    value={row.kind}
                    onChange={(event) => set({ kind: event.target.value as LineRow['kind'] })}
                  >
                    {optionsOf(LINE_KIND_LABELS).map(([kind, text]) => (
                      <option key={kind} value={kind}>
                        {text}
                      </option>
                    ))}
                  </select>
                )}
              </RowField>
              <RowField label="Unit" {...at('unit')}>
                {(control) => (
                  <select {...control} className="cc-select" value={row.unit} onChange={(event) => set({ unit: event.target.value })}>
                    <option value="">{row.kind === 'jasa' ? 'Pilih unit' : 'Tanpa unit'}</option>
                    {optionsOf(UNIT_LABELS).map(([unit, text]) => (
                      <option key={unit} value={unit}>
                        {text}
                      </option>
                    ))}
                  </select>
                )}
              </RowField>
              <RowField label="Jumlah" {...at('quantity')}>
                {(control) => (
                  <input
                    {...control}
                    className="cc-input cc-input--amount"
                    autoComplete="off"
                    inputMode="numeric"
                    maxLength={6}
                    value={row.quantity}
                    onChange={(event) => set({ quantity: event.target.value })}
                  />
                )}
              </RowField>
              {amount('unitPrice', 'Harga satuan')}
              {amount('discount', 'Potongan')}
            </div>
            {rows.length > 1 ? (
              <button
                type="button"
                className="cc-btn cc-btn--ghost"
                onClick={() => {
                  focusNext(null);
                  onChange(value.filter((_, other) => other !== index));
                }}
              >
                Hapus<span className="cc-sr"> {name}</span>
              </button>
            ) : null}
          </fieldset>
        );
      })}
      {rows.length < MAX_LINES ? (
        <button
          type="button"
          data-add
          className="cc-btn cc-btn--ghost cc-row-add"
          onClick={() => {
            const id = randomUuid();
            focusNext(id);
            onChange([...value, JSON.stringify({ ...EMPTY_LINE, id, unit: rows.at(-1)?.unit ?? '' })]);
          }}
        >
          + Tambah baris
        </button>
      ) : null}
      <p role="status" className="cc-fin-total">
        {totals ? (
          <>
            Total <strong>{formatRupiah(totals.total)}</strong>
            {totals.passthrough > 0 ? `, termasuk budget klien ${formatRupiah(totals.passthrough)}` : ''}
          </>
        ) : (
          'Total belum bisa dihitung. Periksa jumlah, harga, dan potongan.'
        )}
      </p>
    </div>
  );
}
