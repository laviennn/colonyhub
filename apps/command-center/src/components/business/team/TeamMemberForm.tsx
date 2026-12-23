'use client';

import { formatWhatsappDisplay, UNIT_SLUGS } from '@colonyhub/content/business';
import type { LimitedList } from '@colonyhub/db';
import {
  ChoiceField,
  labelOf,
  optionsOf,
  RecordFormView,
  RefusalAlert,
  rupiahText,
  rupiahValue,
  SelectField,
  TextField,
  UNIT_LABELS,
  useReading,
  useRecordForm,
} from '../shared';
import { RATE_UNIT_LABELS, TEAM_KIND_LABELS } from './labels';
import type { MemberDetail, MemberView } from './types';

type Values = {
  name: string;
  kind: string;
  units: string[];
  maxActive: string;
  userId: string;
  email: string;
  whatsappDigits: string;
  defaultRate: string;
  rateUnit: string;
};

const valuesOf = (member: MemberView): Values => ({
  name: member.name,
  kind: member.kind,
  units: UNIT_SLUGS.filter((unit) => member.units.includes(unit)),
  maxActive: String(member.maxActive),
  userId: member.userId ?? '',
  email: member.email ?? '',
  whatsappDigits: member.whatsappDigits ? formatWhatsappDisplay(member.whatsappDigits) : '',
  defaultRate: rupiahText(member.defaultRate ?? null),
  rateUnit: member.rateUnit ?? '',
});

const EMPTY: Values = {
  name: '',
  kind: 'tim',
  units: [],
  maxActive: '5',
  userId: '',
  email: '',
  whatsappDigits: '',
  defaultRate: '',
  rateUnit: '',
};

/** With `member` it changes that person. Without `finance:view` the rate is neither shown nor sent. */
export function TeamMemberForm({
  member,
  canLinkAccount,
  canSeeMoney,
  onSaved,
  onCancel,
}: {
  member?: MemberView;
  /** The names of the accounts are for people who may change the team. */
  canLinkAccount: boolean;
  canSeeMoney: boolean;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const accounts = useReading<LimitedList<{ id: string; name: string }>>(
    canLinkAccount ? `/api/business/team/accounts${member ? `?memberId=${member.id}` : ''}` : null,
  );
  const accountOptions = accounts.data?.items.map(({ id, name }) => [id, name] as const) ?? [];
  const url = '/api/business/team';
  const form = useRecordForm<Values, unknown>({
    fields: {
      name: { label: 'Name' },
      kind: { label: 'Type', show: labelOf(TEAM_KIND_LABELS) },
      units: { label: 'Units', show: labelOf(UNIT_LABELS) },
      maxActive: { label: 'Most active deliverables' },
      userId: { label: 'Command Center account', show: labelOf(Object.fromEntries(accountOptions)) },
      email: { label: 'Email' },
      whatsappDigits: { label: 'WhatsApp number' },
      defaultRate: { label: 'Rate (Rp)' },
      rateUnit: { label: 'Rate unit', show: labelOf(RATE_UNIT_LABELS) },
    },
    values: member ? valuesOf(member) : EMPTY,
    revision: member?.revision,
    url: member ? `${url}/${member.id}` : url,
    toBody: ({ units, maxActive, userId, defaultRate, rateUnit, ...values }) => ({
      ...values,
      units: UNIT_SLUGS.filter((unit) => units.includes(unit)),
      maxActive: Number(maxActive),
      // Until the names are there nobody has seen what is chosen.
      ...(accounts.data && { userId }),
      ...(canSeeMoney && { defaultRate: rupiahValue(defaultRate), rateUnit: rateUnit || null }),
    }),
    latest: {
      url: `${url}/${member?.id}`,
      read: (detail: MemberDetail) => ({ values: valuesOf(detail.member), revision: detail.member.revision }),
    },
    onSaved,
  });
  return (
    <RecordFormView
      form={form}
      label={member ? 'Edit member' : 'Add member'}
      submitLabel="Save member"
      onCancel={onCancel}
    >
      <TextField form={form} name="name" autoFocus inputProps={{ maxLength: 160 }} />
      <ChoiceField form={form} name="kind" options={optionsOf(TEAM_KIND_LABELS)} />
      <ChoiceField form={form} name="units" optional options={optionsOf(UNIT_LABELS)} />
      <TextField
        form={form}
        name="maxActive"
        hint="From 1 to 50. Used to mark who is full."
        inputProps={{ inputMode: 'numeric', maxLength: 2 }}
      />
      <TextField form={form} name="whatsappDigits" type="tel" optional hint="Start foreign numbers with a + sign." inputProps={{ maxLength: 40 }} />
      <TextField form={form} name="email" type="email" optional inputProps={{ maxLength: 254 }} />
      {accounts.error ? (
        <RefusalAlert refusal={accounts.error} onRetry={accounts.reload} />
      ) : accounts.data ? (
        <SelectField
          form={form}
          name="userId"
          optional
          empty="Not linked"
          options={accountOptions}
          hint="Only shows whose account this is. Access rights are still set in Settings."
        />
      ) : null}
      {canSeeMoney ? (
        <div className="cc-form-pair">
          <TextField
            form={form}
            name="defaultRate"
            optional
            inputProps={{ inputMode: 'numeric', className: 'cc-input cc-input--amount' }}
          />
          <SelectField form={form} name="rateUnit" optional empty="Choose a rate unit" options={optionsOf(RATE_UNIT_LABELS)} />
        </div>
      ) : null}
    </RecordFormView>
  );
}
