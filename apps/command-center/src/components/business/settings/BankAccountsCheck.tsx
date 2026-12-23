'use client';

import { useEffect, useRef } from 'react';
import type { BankAccount } from '@colonyhub/content/business';
import type { BankAccountChange } from './bank-accounts';

const titleOf = ({ from, to }: BankAccountChange) => (from && to ? 'Diubah' : to ? 'Ditambah' : 'Dihapus');

/** The step between the form and the save: a wrong digit here sends the money of a client elsewhere. */
export function BankAccountsCheck({
  changes,
  busy,
  onConfirm,
  onBack,
}: {
  changes: BankAccountChange[];
  busy: boolean;
  onConfirm: () => void;
  onBack: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);

  return (
    <section className="cc-form" aria-labelledby="bank-accounts-check" aria-busy={busy}>
      <h3 ref={title} id="bank-accounts-check" tabIndex={-1} className="cc-lead-title cc-check-title">
        Periksa perubahan rekening
      </h3>
      <p>
        {/* The number says that there is more below the edge of a small screen. */}
        <strong>{changes.length} perubahan.</strong> Klien membayar ke rekening yang tercetak di invoice, jadi cocokkan
        setiap angka dengan data dari bank.
      </p>
      <ul className="cc-activities">
        {changes.map((change, index) => (
          <li key={index}>
            <strong>{titleOf(change)}</strong>
            <dl className="cc-facts">
              {change.from ? <Account term={change.to ? 'Sebelumnya' : 'Tidak dipakai lagi'} account={change.from} /> : null}
              {change.to ? <Account term={change.from ? 'Menjadi' : 'Rekening baru'} account={change.to} /> : null}
            </dl>
          </li>
        ))}
      </ul>
      <div className="cc-actions cc-form-actions">
        <button type="button" className="cc-btn cc-btn--navy" aria-disabled={busy} onClick={() => (busy ? undefined : onConfirm())}>
          {busy ? 'Menyimpan…' : 'Sudah benar, simpan'}
        </button>
        <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={busy} onClick={() => (busy ? undefined : onBack())}>
          Kembali
        </button>
      </div>
    </section>
  );
}

function Account({ term, account: { bank, number, holder } }: { term: string; account: BankAccount }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>
        {bank} <span className="mono">{number}</span>
        {'\n'}Atas nama {holder}
      </dd>
    </div>
  );
}
