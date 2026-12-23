'use client';

import { useEffect, useId, useRef } from 'react';
import type { BankAccount } from '@colonyhub/content/business';
import { usePanel } from '../shared';
import { BankLogo } from '../shared/BankLogo';
import { BANK_NAMES, bankLogoOf } from '../shared/bank-logos';
import { accountsToText, textToAccounts } from './bank-accounts';

const MAX_ACCOUNTS = 10;
const COLUMNS = [
  { name: 'bank', label: 'Bank', maxLength: 100, inputMode: undefined },
  { name: 'number', label: 'Account number', maxLength: 50, inputMode: 'numeric' },
  { name: 'holder', label: 'Account name', maxLength: 160, inputMode: undefined },
] as const;

/** The bank accounts of a form, each with its own fields and messages. */
export function BankAccountsField({
  texts,
  issues,
  onChange,
}: {
  texts: string[];
  issues: Record<string, string>;
  onChange: (texts: string[]) => void;
}) {
  const id = useId();
  const panel = usePanel();
  const field = useRef<HTMLFieldSetElement>(null);
  const focusNext = useRef<'last' | 'add' | null>(null);
  const accounts = textToAccounts(texts);

  // The row or button to go to exists only after the change is in the page.
  useEffect(() => {
    const rows = field.current?.querySelectorAll<HTMLElement>('[data-first]');
    if (focusNext.current === 'last') rows?.[rows.length - 1]?.focus();
    if (focusNext.current === 'add') field.current?.querySelector<HTMLElement>('[data-add]')?.focus();
    focusNext.current = null;
  }, [texts.length]);

  const replace = (next: BankAccount[], focus: typeof focusNext.current = null) => {
    focusNext.current = focus;
    // Adding and removing are no typing, but closing the panel must ask about them too.
    if (focus) panel?.touch();
    onChange(accountsToText(next));
  };

  return (
    <fieldset ref={field} className="cc-choices cc-accounts" aria-describedby={`${id}-hint`}>
      <legend>
        Accounts<span className="cc-optional"> optional</span>
      </legend>
      <p id={`${id}-hint`} className="cc-ss-muted">
        Clients pay to these accounts. Changes are shown once more before they are saved. For
        a known bank, the logo is added to your invoices.
      </p>
      <datalist id={`${id}-banks`}>
        {BANK_NAMES.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {accounts.map((account, index) => (
        <fieldset key={index} className="cc-account-fields">
          <legend>Account {index + 1}</legend>
          {COLUMNS.map(({ name, label, maxLength, inputMode }) => {
            const inputId = `${id}-${index}-${name}`;
            const error = issues[`bankAccounts.${index}.${name}`];
            const logo = name === 'bank' ? bankLogoOf(account.bank) : null;
            return (
              <div key={name} className="cc-field">
                <label htmlFor={inputId}>{label}</label>
                <input
                  id={inputId}
                  className="cc-input"
                  autoComplete="off"
                  aria-required
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${inputId}-error` : undefined}
                  data-first={name === 'bank' || undefined}
                  maxLength={maxLength}
                  inputMode={inputMode}
                  list={name === 'bank' ? `${id}-banks` : undefined}
                  value={account[name]}
                  onChange={(event) =>
                    replace(accounts.map((row, i) => (i === index ? { ...row, [name]: event.target.value } : row)))
                  }
                />
                {logo ? (
                  <span className="cc-bank-plate">
                    <BankLogo logo={logo} alt={`Logo of ${logo.name}`} />
                  </span>
                ) : null}
                {error ? (
                  <p id={`${inputId}-error`} className="cc-ss-error">
                    {error}
                  </p>
                ) : null}
              </div>
            );
          })}
          <button
            type="button"
            className="cc-btn cc-btn--ghost cc-btn--sm"
            onClick={() => replace(accounts.filter((_, i) => i !== index), 'add')}
          >
            Delete account {index + 1}
          </button>
        </fieldset>
      ))}
      {issues.bankAccounts ? <p className="cc-ss-error">{issues.bankAccounts}</p> : null}
      {accounts.length < MAX_ACCOUNTS ? (
        <button
          type="button"
          data-add
          className="cc-btn cc-btn--ghost"
          onClick={() => replace([...accounts, { bank: '', number: '', holder: '' }], 'last')}
        >
          + Add account
        </button>
      ) : null}
    </fieldset>
  );
}
