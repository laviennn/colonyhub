'use client';

import Link from 'next/link';
import { useState } from 'react';
import { SidePanel, useNotice } from '../shared';
import { QuickLeadForm } from './QuickLeadForm';
import { CLIENT_TABS, type ClientTab } from './tabs';

/** The title of every tab, with the button that has to be close by at any moment. */
export function ClientsHead({ canCreate }: { canCreate: boolean }) {
  return (
    <div className="cc-page-head">
      <h1>Prospek &amp; Klien</h1>
      {canCreate ? <QuickLeadButton /> : null}
    </div>
  );
}

/** The quick form, from any page inside a `BusinessScreen`. Only for `clients:create`. */
export function QuickLeadButton() {
  const [isOpen, setIsOpen] = useState(false);
  const notify = useNotice();
  return (
    <>
      <button type="button" className="cc-btn cc-btn--lime" onClick={() => setIsOpen(true)}>
        + Catat prospek
      </button>
      <SidePanel open={isOpen} onClose={() => setIsOpen(false)} title="Catat prospek">
        <QuickLeadForm
          onCancel={() => setIsOpen(false)}
          onDone={(notice) => {
            setIsOpen(false);
            notify(notice);
          }}
        />
      </SidePanel>
    </>
  );
}

export function ClientTabs({ current }: { current: ClientTab }) {
  return (
    <nav aria-label="Bagian Prospek & Klien" className="cc-filters">
      {Object.entries(CLIENT_TABS).map(([tab, label]) => (
        <Link
          key={tab}
          href={tab === 'prospek' ? '/clients' : `/clients?bagian=${tab}`}
          className="cc-pill"
          aria-current={tab === current ? 'page' : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
