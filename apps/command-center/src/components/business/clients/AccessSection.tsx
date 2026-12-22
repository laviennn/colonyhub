'use client';

import { useState } from 'react';
import { todayJakarta } from '@colonyhub/content/business';
import {
  EmptyState,
  formatDate,
  RecordFormView,
  SidePanel,
  TextField,
  useNotice,
  useRecordForm,
  type Fields,
} from '../shared';
import type { AccessView, ClientAccess } from './types';

/** Who holds access to what for one client. Revoked records stay below as history. */
export function AccessSection({
  clientId,
  records,
  access,
}: {
  clientId: string;
  records: AccessView[];
  access: ClientAccess;
}) {
  const [isAdding, setIsAdding] = useState(false);
  const [revoking, setRevoking] = useState<AccessView | null>(null);
  const notify = useNotice();
  const active = records.filter(({ revokedOn }) => !revokedOn);
  const revoked = records.filter(({ revokedOn }) => revokedOn);

  return (
    <section className="cc-card cc-stack" aria-labelledby="client-access">
      <div className="cc-section-head">
        <h2 id="client-access" className="cc-card-title">
          Akses
        </h2>
        {access.create ? (
          <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setIsAdding(true)}>
            + Catat akses
          </button>
        ) : null}
      </div>
      <p className="cc-ss-muted">
        Catat siapa yang memegang akses. Kata sandi disimpan di password manager, bukan di sini.
      </p>
      {active.length === 0 ? (
        <EmptyState>Belum ada akses yang sedang dipegang.</EmptyState>
      ) : (
        <ul className="cc-list">
          {active.map((record) => (
            <li key={record.id} className="cc-list-row cc-client-row">
              <AccessRecord record={record} />
              {access.edit ? (
                <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setRevoking(record)}>
                  Akses dicabut<span className="cc-sr"> ({record.serviceName}, {record.holderName})</span>
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {revoked.length > 0 ? (
        <>
          <h3 className="cc-section-title">Riwayat</h3>
          <ul className="cc-list" aria-label="Akses yang sudah dicabut">
            {revoked.map((record) => (
              <li key={record.id} className="cc-list-row cc-client-row">
                <AccessRecord record={record} />
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <SidePanel open={isAdding} onClose={() => setIsAdding(false)} title="Catat akses">
        <AccessForm
          clientId={clientId}
          onCancel={() => setIsAdding(false)}
          onSaved={() => {
            setIsAdding(false);
            notify('Akses tercatat.');
          }}
        />
      </SidePanel>
      <SidePanel open={revoking !== null} onClose={() => setRevoking(null)} title="Akses dicabut" variant="dialog">
        {revoking ? (
          <RevokeForm
            key={revoking.id}
            clientId={clientId}
            record={revoking}
            onCancel={() => setRevoking(null)}
            onSaved={() => {
              setRevoking(null);
              notify('Akses ditandai sudah dicabut.');
            }}
          />
        ) : null}
      </SidePanel>
    </section>
  );
}

function AccessRecord({ record }: { record: AccessView }) {
  const { serviceName, accountHint, holderName, vaultReference, grantedOn, revokedOn } = record;
  return (
    <div className="cc-list-main">
      <p className="cc-list-title">{serviceName}</p>
      <p>
        Dipegang {holderName}
        {accountHint ? `, akun ${accountHint}` : ''}
      </p>
      {vaultReference ? <p className="cc-ss-muted">Di password manager: {vaultReference}</p> : null}
      <p className="cc-list-meta">
        Diberikan {formatDate(grantedOn)}
        {revokedOn ? `, dicabut ${formatDate(revokedOn)}` : ''}
      </p>
    </div>
  );
}

type FormProps = { clientId: string; onSaved: () => void; onCancel: () => void };

type AccessValues = {
  serviceName: string;
  holderName: string;
  accountHint: string;
  vaultReference: string;
  grantedOn: string;
};

const ACCESS_FIELDS: Fields<AccessValues> = {
  serviceName: { label: 'Layanan' },
  holderName: { label: 'Pemegang akses' },
  accountHint: { label: 'Petunjuk akun' },
  vaultReference: { label: 'Nama entri di password manager' },
  grantedOn: { label: 'Diberikan pada' },
};

function AccessForm({ clientId, onSaved, onCancel }: FormProps) {
  const form = useRecordForm<AccessValues, unknown>({
    fields: ACCESS_FIELDS,
    values: { serviceName: '', holderName: '', accountHint: '', vaultReference: '', grantedOn: todayJakarta() },
    url: `/api/business/clients/${clientId}/access`,
    toBody: (values) => values,
    onSaved,
  });
  return (
    <RecordFormView form={form} label="Catat akses" submitLabel="Simpan akses" onCancel={onCancel}>
      <p className="cc-ss-muted">Jangan tulis kata sandi di isian mana pun.</p>
      <TextField
        form={form}
        name="serviceName"
        autoFocus
        inputProps={{ maxLength: 100, placeholder: 'Contoh: hosting, Meta Business' }}
      />
      <TextField form={form} name="holderName" inputProps={{ maxLength: 160 }} />
      <TextField
        form={form}
        name="accountHint"
        optional
        hint="Cukup untuk mengenali akunnya, misalnya nama pengguna."
        inputProps={{ maxLength: 200 }}
      />
      <TextField form={form} name="vaultReference" optional inputProps={{ maxLength: 200 }} />
      <TextField form={form} name="grantedOn" type="date" />
    </RecordFormView>
  );
}

function RevokeForm({ clientId, record, onSaved, onCancel }: FormProps & { record: AccessView }) {
  const form = useRecordForm<{ revokedOn: string }, unknown>({
    fields: { revokedOn: { label: 'Dicabut pada' } },
    values: { revokedOn: todayJakarta() },
    url: `/api/business/clients/${clientId}/access/${record.id}/revoke`,
    toBody: (values) => values,
    onSaved,
  });
  return (
    <RecordFormView form={form} label="Akses dicabut" submitLabel="Simpan" onCancel={onCancel}>
      <p>
        {record.serviceName}, dipegang {record.holderName}. Catatan ini tetap terlihat sebagai riwayat.
      </p>
      <TextField form={form} name="revokedOn" type="date" autoFocus />
    </RecordFormView>
  );
}
