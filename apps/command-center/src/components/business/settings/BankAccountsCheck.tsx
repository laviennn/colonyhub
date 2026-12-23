'use client';

import { plural } from '@colonyhub/content/business';
import { useEffect, useRef } from 'react';
import type { BankAccount, BankAccountChange } from '@colonyhub/content/business';

const titleOf = ({ from, to }: BankAccountChange) => (from && to ? 'Changed' : to ? 'Added' : 'Deleted');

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
        Check the account changes
      </h3>
      <p>
        {/* The number says that there is more below the edge of a small screen. */}
        <strong>{plural(changes.length, 'change')}.</strong> Clients pay to the account printed on the invoice, so compare every digit with the details from the bank.
      </p>
      <ul className="cc-activities">
        {changes.map((change, index) => (
          <li key={index}>
            <strong>{titleOf(change)}</strong>
            <dl className="cc-facts">
              {change.from ? <Account term={change.to ? 'Before' : 'No longer used'} account={change.from} /> : null}
              {change.to ? <Account term={change.from ? 'Now' : 'New account'} account={change.to} /> : null}
            </dl>
          </li>
        ))}
      </ul>
      <div className="cc-actions cc-form-actions">
        <button type="button" className="cc-btn cc-btn--navy" aria-disabled={busy} onClick={() => (busy ? undefined : onConfirm())}>
          {busy ? 'Saving…' : 'Correct, save'}
        </button>
        <button type="button" className="cc-btn cc-btn--ghost" aria-disabled={busy} onClick={() => (busy ? undefined : onBack())}>
          Back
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
        {'\n'}Account name {holder}
      </dd>
    </div>
  );
}
