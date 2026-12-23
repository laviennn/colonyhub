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
            Profil bisnis
          </h2>
          <p className="cc-ss-muted">
            Dicetak di proposal dan invoice. Hanya superadmin yang bisa melihat dan mengubahnya di sini.
          </p>
        </div>
        {profile ? (
          <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setIsEditing(true)}>
            Ubah profil bisnis
          </button>
        ) : null}
      </div>

      {!hasDatabase ? (
        <EmptyState>
          Butuh database. Profil bisnis disimpan di PostgreSQL, dan Command Center ini belum terhubung ke sana.
        </EmptyState>
      ) : profile ? (
        <ProfileFacts profile={profile} />
      ) : (
        <EmptyState
          action={
            <button type="button" className="cc-btn cc-btn--navy" onClick={() => setIsEditing(true)}>
              Isi profil bisnis
            </button>
          }
        >
          Profil bisnis belum diisi. Siapkan nama legal, alamat, dan rekening yang resmi, karena klien membacanya di
          proposal dan membayar ke rekening itu.
        </EmptyState>
      )}

      <SidePanel open={isEditing} onClose={() => setIsEditing(false)} title="Profil bisnis">
        <BusinessProfileForm
          profile={profile}
          onCancel={() => setIsEditing(false)}
          onSaved={() => {
            setIsEditing(false);
            notify('Profil bisnis tersimpan.');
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
        <Fact term="Nama legal">{profile.legalName}</Fact>
        <Fact term="Alamat">{profile.address}</Fact>
        <Fact term="Email">{profile.email}</Fact>
        <Fact term="Telepon">{profile.phone}</Fact>
        <Fact term="NPWP">{profile.taxId}</Fact>
        <Fact term="Catatan kaki, Indonesia">{documentFooter.id}</Fact>
        <Fact term="Catatan kaki, Inggris">{documentFooter.en}</Fact>
      </dl>
      <div className="cc-stack cc-stack--tight">
        <h3 className="cc-section-title">Rekening</h3>
        {bankAccounts.length > 0 ? (
          <ul className="cc-list">
            {bankAccounts.map(({ bank, number, holder }) => (
              <li key={`${bank} ${number}`} className="cc-list-row">
                <div className="cc-list-main">
                  <p className="cc-list-title">
                    {bank} <span className="mono">{number}</span>
                  </p>
                  <p className="cc-anywhere">Atas nama {holder}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="cc-ss-muted">Belum ada rekening. Invoice membutuhkan paling sedikit satu.</p>
        )}
      </div>
    </>
  );
}
