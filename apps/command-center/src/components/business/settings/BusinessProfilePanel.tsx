'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import type { BusinessProfile } from '@colonyhub/content/business';
// Not from the index: this part is loaded with Settings for everyone, and the forms are heavy.
import { useNotice } from '../shared/BusinessScreen';
import { SidePanel } from '../shared/SidePanel';
import { EmptyState, Fact, LoadingState } from '../shared/states';

const BusinessProfileForm = dynamic(() => import('./BusinessProfileForm').then((file) => file.BusinessProfileForm), {
  loading: () => <LoadingState />,
});

/** The part of Settings that only a superadmin gets. Null means that nobody has filled it in yet. */
export function BusinessProfilePanel({
  profile,
  hasDatabase,
}: {
  profile: BusinessProfile | null;
  hasDatabase: boolean;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const notify = useNotice();

  return (
    <section className="cc-card cc-stack" aria-labelledby="business-profile">
      <div className="cc-section-head">
        <div>
          <h2 id="business-profile" className="cc-card-title">
            Business profile
          </h2>
          <p className="cc-ss-muted">
            Printed on proposals and invoices. Only a superadmin can see and change it here.
          </p>
        </div>
        {profile ? (
          <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setIsEditing(true)}>
            Edit business profile
          </button>
        ) : null}
      </div>

      {!hasDatabase ? (
        <EmptyState>
          A database is needed. The business profile is stored in PostgreSQL, and this Command Center is not connected to it yet.
        </EmptyState>
      ) : profile ? (
        <ProfileFacts profile={profile} />
      ) : (
        <EmptyState
          action={
            <button type="button" className="cc-btn cc-btn--navy" onClick={() => setIsEditing(true)}>
              Fill in the business profile
            </button>
          }
        >
          The business profile is empty. Have the official legal name, address and bank account ready, because clients read them on proposals and pay to that account.
        </EmptyState>
      )}

      <SidePanel open={isEditing} onClose={() => setIsEditing(false)} title="Business profile">
        <BusinessProfileForm
          profile={profile}
          onCancel={() => setIsEditing(false)}
          onSaved={() => {
            setIsEditing(false);
            notify('Business profile saved.');
          }}
        />
      </SidePanel>
    </section>
  );
}

function ProfileFacts({ profile }: { profile: BusinessProfile }) {
  const { bankAccounts, documentFooter } = profile;
  return (
    <>
      <dl className="cc-facts cc-facts--wide">
        <Fact term="Legal name">{profile.legalName}</Fact>
        <Fact term="Address">{profile.address}</Fact>
        <Fact term="Email">{profile.email}</Fact>
        <Fact term="Phone">{profile.phone}</Fact>
        <Fact term="NPWP">{profile.taxId}</Fact>
        <Fact term="Footer, Indonesian">{documentFooter.id}</Fact>
        <Fact term="Footer, English">{documentFooter.en}</Fact>
      </dl>
      <div className="cc-stack cc-stack--tight">
        <h3 className="cc-section-title">Accounts</h3>
        {bankAccounts.length > 0 ? (
          <ul className="cc-list">
            {bankAccounts.map(({ bank, number, holder }) => (
              <li key={`${bank} ${number}`} className="cc-list-row">
                <div className="cc-list-main">
                  <p className="cc-list-title">
                    {bank} <span className="mono">{number}</span>
                  </p>
                  <p className="cc-anywhere">Account name {holder}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="cc-ss-muted">No bank account yet. Invoices need at least one.</p>
        )}
      </div>
    </>
  );
}
