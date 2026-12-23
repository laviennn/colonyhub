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
          Access
        </h2>
        {access.create ? (
          <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setIsAdding(true)}>
            + Record access
          </button>
        ) : null}
      </div>
      <p className="cc-ss-muted">
        Record who holds access. Keep passwords in the password manager, not here.
      </p>
      {active.length === 0 ? (
        <EmptyState>No access is held right now.</EmptyState>
      ) : (
        <ul className="cc-list">
          {active.map((record) => (
            <li key={record.id} className="cc-list-row cc-client-row">
              <AccessRecord record={record} />
              {access.edit ? (
                <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setRevoking(record)}>
                  Revoke access<span className="cc-sr"> ({record.serviceName}, {record.holderName})</span>
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {revoked.length > 0 ? (
        <>
          <h3 className="cc-section-title">History</h3>
          <ul className="cc-list" aria-label="Revoked access">
            {revoked.map((record) => (
              <li key={record.id} className="cc-list-row cc-client-row">
                <AccessRecord record={record} />
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <SidePanel open={isAdding} onClose={() => setIsAdding(false)} title="Record access">
        <AccessForm
          clientId={clientId}
          onCancel={() => setIsAdding(false)}
          onSaved={() => {
            setIsAdding(false);
            notify('Access recorded.');
          }}
        />
      </SidePanel>
      <SidePanel open={revoking !== null} onClose={() => setRevoking(null)} title="Revoke access" variant="dialog">
        {revoking ? (
          <RevokeForm
            key={revoking.id}
            clientId={clientId}
            record={revoking}
            onCancel={() => setRevoking(null)}
            onSaved={() => {
              setRevoking(null);
              notify('Access marked as revoked.');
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
        Held by {holderName}
        {accountHint ? `, account ${accountHint}` : ''}
      </p>
      {vaultReference ? <p className="cc-ss-muted">In the password manager: {vaultReference}</p> : null}
      <p className="cc-list-meta">
        Granted {formatDate(grantedOn)}
        {revokedOn ? `, revoked ${formatDate(revokedOn)}` : ''}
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
  serviceName: { label: 'Service' },
  holderName: { label: 'Access holder' },
  accountHint: { label: 'Account hint' },
  vaultReference: { label: 'Entry name in the password manager' },
  grantedOn: { label: 'Granted on' },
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
    <RecordFormView form={form} label="Record access" submitLabel="Save access" onCancel={onCancel}>
      <p className="cc-ss-muted">Do not write a password in any field.</p>
      <TextField
        form={form}
        name="serviceName"
        autoFocus
        inputProps={{ maxLength: 100, placeholder: 'For example: hosting, Meta Business' }}
      />
      <TextField form={form} name="holderName" inputProps={{ maxLength: 160 }} />
      <TextField
        form={form}
        name="accountHint"
        optional
        hint="Enough to recognise the account, such as a username."
        inputProps={{ maxLength: 200 }}
      />
      <TextField form={form} name="vaultReference" optional inputProps={{ maxLength: 200 }} />
      <TextField form={form} name="grantedOn" type="date" />
    </RecordFormView>
  );
}

function RevokeForm({ clientId, record, onSaved, onCancel }: FormProps & { record: AccessView }) {
  const form = useRecordForm<{ revokedOn: string }, unknown>({
    fields: { revokedOn: { label: 'Revoked on' } },
    values: { revokedOn: todayJakarta() },
    url: `/api/business/clients/${clientId}/access/${record.id}/revoke`,
    toBody: (values) => values,
    onSaved,
  });
  return (
    <RecordFormView form={form} label="Revoke access" submitLabel="Save" onCancel={onCancel}>
      <p>
        {record.serviceName}, held by {record.holderName}. This record stays visible as history.
      </p>
      <TextField form={form} name="revokedOn" type="date" autoFocus />
    </RecordFormView>
  );
}
