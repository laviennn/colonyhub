'use client';

import type { ReactNode } from 'react';
import { formatRupiah, parseRupiah, type InvoiceState, type Model, type RetainerStatus } from '@colonyhub/content/business';
import { ClientPicker, type PickedClient } from '../proposals/ClientPicker';
import { MODEL_LABELS } from '../proposals/labels';
import {
  optionsOf,
  RecordFormView,
  refusal,
  SidePanel,
  TextAreaField,
  TextField,
  useReading,
  useRecordForm,
  type Fields,
  type Mutation,
  type RecordForm,
  type Refusal,
} from '../shared';
import { INVOICE_STATE_LABELS, RETAINER_STATUS_LABELS } from './labels';
import { AMOUNT_HELP } from './lines';

const STATE_BADGES: Record<InvoiceState, string> = {
  draft: '',
  belum_dibayar: 'cc-badge--contacted',
  sebagian: 'cc-badge--new',
  terlambat: 'cc-fin-late',
  lunas: 'cc-badge--published',
  ditutup: 'cc-badge--archived',
  batal: 'cc-badge--archived',
};
export const InvoiceBadge = ({ state }: { state: InvoiceState }) => (
  <span className={`cc-badge ${STATE_BADGES[state]}`}>{INVOICE_STATE_LABELS[state]}</span>
);

const RETAINER_BADGES: Record<RetainerStatus, string> = {
  menunggu: 'cc-badge--new',
  aktif: 'cc-badge--published',
  jeda: 'cc-badge--contacted',
  selesai: 'cc-badge--archived',
};
export const RetainerBadge = ({ status }: { status: RetainerStatus }) => (
  <span className={`cc-badge ${RETAINER_BADGES[status]}`}>{RETAINER_STATUS_LABELS[status]}</span>
);

export const MODEL_OPTIONS = optionsOf(MODEL_LABELS);
export const modelName = (model: Model | null) => (model ? MODEL_LABELS[model] : null);

/** What an amount field makes of the text in it, so that a zero too many is easy to see. */
export function readingOf(text: string): string {
  if (text.trim() === '') return 'Tulis seperti 1.500.000.';
  const amount = parseRupiah(text);
  return amount === null ? AMOUNT_HELP : formatRupiah(amount);
}

type TextName<V> = { [K in keyof V]: V[K] extends string ? K : never }[keyof V] & string;

export function AmountField<V extends Record<string, string | boolean | string[]>>({
  form,
  name,
  ...props
}: {
  form: RecordForm<V>;
  name: TextName<V>;
  optional?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <TextField
      form={form}
      // The type of the field cannot follow the one above through its own generic.
      name={name as never}
      hint={readingOf(form.values[name] as string)}
      inputProps={{ inputMode: 'numeric', maxLength: 20, className: 'cc-input cc-input--amount' }}
      {...props}
    />
  );
}

/** Refuses a form in the browser, with a message at each field. Null when there is nothing to say. */
export const localRefusal = (issues: Record<string, string>): Refusal | null =>
  Object.keys(issues).length === 0
    ? null
    : refusal('incomplete', 'Periksa lagi isian yang ditandai.', { issues });

const CLIENTS_URL = '/api/business/finance/clients';
export const FinanceClientPicker = (props: Omit<Parameters<typeof ClientPicker>[0], 'url'>) => (
  <ClientPicker {...props} url={CLIENTS_URL} />
);

type Named = { id: string; name: string };
type ClientWork = { projects: Named[]; leads: { id: string; title: string }[] };

/** What can be chosen once the client is known. `current` is what is stored, for while the rest loads. */
export function useClientWork(client: PickedClient | null, current: { project?: Named | null } = {}) {
  const { data, loading, error, reload } = useReading<ClientWork>(client ? `${CLIENTS_URL}/${client.id}` : null);
  const projects = data?.projects ?? (current.project ? [current.project] : []);
  return {
    projects: projects.map(({ id, name }) => [id, name] as const),
    leads: (data?.leads ?? []).map(({ id, title }) => [id, title] as const),
    loading,
    error,
    reload,
  };
}

/** A small form in a dialog for what is done to a record, with a reason, a date or both. */
export function ActionDialog<V extends Record<string, string>>({
  open,
  title,
  onClose,
  ...form
}: { open: boolean; title: string } & ActionFormProps<V>) {
  return (
    <SidePanel open={open} onClose={onClose} title={title} variant="dialog">
      <ActionForm title={title} onClose={onClose} {...form} />
    </SidePanel>
  );
}

type ActionFormProps<V extends Record<string, string>> = {
  submitLabel: string;
  /** `type` is a date or, without it, a text of several lines. */
  fields: { [K in keyof V]: { label: string; type?: 'date'; hint?: string; max?: string } };
  values: V;
  mutation: (values: V) => Mutation;
  onClose: () => void;
  onDone: () => void;
  children?: ReactNode;
};

function ActionForm<V extends Record<string, string>>({
  title,
  submitLabel,
  fields,
  values,
  mutation,
  onClose,
  onDone,
  children,
}: { title: string } & ActionFormProps<V>) {
  const names = Object.keys(fields) as (keyof V & string)[];
  const form = useRecordForm<V, unknown>({
    fields: fields as Fields<V>,
    values,
    url: '',
    toBody: (sent) => sent,
    mutation,
    prepare: async (sent) =>
      localRefusal(Object.fromEntries(names.filter((name) => !sent[name]!.trim()).map((name) => [name, 'Wajib diisi.']))),
    onSaved: onDone,
  });
  return (
    <RecordFormView form={form} label={title} submitLabel={submitLabel} onCancel={onClose}>
      {children}
      {names.map((name, index) => {
        const { type, hint, max } = fields[name];
        const field = { form, name: name as never, hint, autoFocus: index === 0 };
        return type === 'date' ? (
          <TextField key={name} {...field} type="date" inputProps={{ max }} />
        ) : (
          <TextAreaField key={name} {...field} />
        );
      })}
    </RecordFormView>
  );
}
