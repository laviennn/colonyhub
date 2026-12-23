'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { InvoiceRecord } from '@colonyhub/db';
import type { PickedClient } from '../proposals/ClientPicker';
import type { AsJson } from '../proposals/types';
import {
  LeaveGuard,
  LOCALE_LABELS,
  optionsOf,
  RecordFormView,
  RefusalAlert,
  SelectField,
  TextAreaField,
  useNotice,
  useRecordForm,
} from '../shared';
import { LineRows } from './LineRows';
import { EMPTY_LINE, lineIssues, packLines, readLines, toLines } from './lines';
import { FinanceClientPicker, localRefusal, MODEL_OPTIONS, useClientWork } from './parts';
import type { InvoiceView } from './types';

type Saved = AsJson<InvoiceRecord>;
type Values = {
  clientId: string;
  projectId: string;
  leadId: string;
  model: string;
  locale: string;
  notes: string;
  lines: string[];
};

const FIELDS = {
  clientId: { label: 'Klien' },
  projectId: { label: 'Proyek' },
  leadId: { label: 'Prospek asal' },
  model: { label: 'Model' },
  locale: { label: 'Bahasa invoice' },
  notes: { label: 'Catatan di invoice' },
  lines: { label: 'Baris', isLong: true, show: (text: string) => readLines([text])[0]!.description || '(tanpa uraian)' },
};

const valuesOf = (invoice: Saved): Values => ({
  clientId: invoice.clientId,
  projectId: invoice.projectId ?? '',
  leadId: invoice.leadId ?? '',
  model: invoice.model ?? '',
  locale: invoice.locale,
  notes: invoice.notes ?? '',
  lines: packLines(invoice.lines),
});

const checkForm = async ({ clientId, lines }: Values) =>
  localRefusal({ ...(clientId ? {} : { clientId: 'Pilih kliennya dulu.' }), ...lineIssues(lines) });

const Lines = ({ form }: { form: ReturnType<typeof useRecordForm<Values, Saved>> }) => (
  <section className="cc-card cc-stack" aria-labelledby="invoice-lines">
    <h2 id="invoice-lines" className="cc-card-title">
      Yang ditagih
    </h2>
    <LineRows value={form.values.lines} issues={form.issues} onChange={(lines) => form.set('lines', lines)} />
  </section>
);

/** A new invoice. It is a draft without a number until someone issues it. */
export function NewInvoiceForm({
  client: initialClient,
  projectId,
  seeClients,
}: {
  client: PickedClient | null;
  projectId: string;
  seeClients: boolean;
}) {
  const router = useRouter();
  const [client, setClient] = useState(initialClient);
  const [isSaved, setIsSaved] = useState(false);
  const work = useClientWork(client);
  const [initial] = useState<Values>(() => ({
    clientId: initialClient?.id ?? '',
    projectId: initialClient ? projectId : '',
    leadId: '',
    model: '',
    locale: '',
    notes: '',
    lines: [JSON.stringify(EMPTY_LINE)],
  }));
  const form = useRecordForm<Values, Saved>({
    fields: FIELDS,
    values: initial,
    url: '/api/business/invoices',
    prepare: checkForm,
    // What is left open follows the project and the client.
    toBody: (values) => ({
      clientId: values.clientId,
      projectId: values.projectId || null,
      leadId: values.leadId || undefined,
      model: values.model || undefined,
      locale: values.locale || undefined,
      notes: values.notes,
      lines: toLines(values.lines),
    }),
    onSaved: ({ id }) => {
      setIsSaved(true);
      router.push(`/finance/invoices/${id}`);
      // Busy until the other page is there: another click would store a second draft.
      return new Promise<void>(() => {});
    },
  });
  return (
    <>
      <div className="cc-page-head cc-client-head">
        <div>
          <Link href="/finance" className="cc-text-link">
            Finance
          </Link>
          <h1>Buat invoice</h1>
        </div>
      </div>
      <RecordFormView
        form={form}
        label="Buat invoice"
        submitLabel="Simpan draft"
        busyLabel={isSaved ? 'Membuka invoice…' : undefined}
      >
        <section className="cc-card cc-stack" aria-labelledby="invoice-basis">
          <h2 id="invoice-basis" className="cc-card-title">
            Untuk siapa
          </h2>
          <FinanceClientPicker
            value={client}
            error={form.issues.clientId}
            onChange={(next) => {
              setClient(next);
              form.set('clientId', next?.id ?? '');
              // Both belong to one client.
              form.set('projectId', '');
              form.set('leadId', '');
            }}
          />
          {client ? <BasisFields form={form} work={work} seeClients={seeClients} isNew /> : null}
        </section>
        <Lines form={form} />
      </RecordFormView>
      <LeaveGuard when={!isSaved && JSON.stringify(form.values) !== JSON.stringify(initial)} />
    </>
  );
}

/** A stored draft. Issuing and cancelling are up to the screen around it. */
export function InvoiceEditor({
  invoice,
  clientName,
  projectName,
  seeClients,
  onIssue,
}: {
  invoice: InvoiceView['invoice'];
  clientName: string;
  projectName: string | null;
  seeClients: boolean;
  /** Null for someone who may not issue. Gets the revision that was saved last. */
  onIssue: ((revision: number) => void) | null;
}) {
  const notify = useNotice();
  const isIssuing = useRef(false);
  const hasSource = invoice.sourceMilestoneId !== null || invoice.retainerId !== null;
  const project = invoice.projectId ? { id: invoice.projectId, name: projectName ?? '' } : null;
  const work = useClientWork(hasSource ? null : { id: invoice.clientId, name: clientName }, { project });
  const url = `/api/business/invoices/${invoice.id}`;
  const form = useRecordForm<Values, Saved>({
    fields: FIELDS,
    values: valuesOf(invoice),
    revision: invoice.revision,
    url,
    prepare: checkForm,
    toBody: (values) => ({
      clientId: values.clientId,
      // Those of a milestone or a retainer cannot change, so they are not sent.
      ...(!hasSource && { projectId: values.projectId || null, leadId: seeClients ? values.leadId || null : undefined }),
      model: values.model || null,
      locale: values.locale,
      notes: values.notes,
      lines: toLines(values.lines),
    }),
    latest: {
      url,
      read: ({ invoice: latest }: InvoiceView) =>
        latest.status === 'draft' ? { values: valuesOf(latest), revision: latest.revision } : null,
    },
    onSaved: (saved, sent) => {
      form.accept(valuesOf(saved), saved.revision, sent);
      if (isIssuing.current) onIssue?.(saved.revision);
      else notify('Draft invoice tersimpan.');
    },
  });
  const isDirty = JSON.stringify(form.values) !== JSON.stringify(form.stored);
  // Someone else changed the draft: show that, unless something is typed here. Saving that finds the difference.
  useEffect(() => {
    if (!isDirty && !form.busy && invoice.revision > form.revision!) form.accept(valuesOf(invoice), invoice.revision, form.values);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the page brings another revision
  }, [invoice.revision]);
  const submit = async () => {
    await form.submit();
    isIssuing.current = false;
  };
  const issue = () => {
    if (form.busy) return;
    if (!isDirty) return onIssue?.(form.revision!);
    isIssuing.current = true;
    void submit();
  };
  return (
    <>
      <RecordFormView
        form={{ ...form, submit }}
        label="Isi invoice"
        submitLabel="Simpan draft"
        note={
          <p role="status" className="cc-save-note">
            {isDirty ? 'Ada perubahan yang belum disimpan' : 'Semua perubahan tersimpan'}
          </p>
        }
        actions={
          onIssue ? (
            <button type="button" className="cc-btn cc-btn--lime" aria-disabled={form.busy} onClick={issue}>
              Terbitkan…
            </button>
          ) : null
        }
      >
        <section className="cc-card cc-stack" aria-labelledby="invoice-basis">
          <h2 id="invoice-basis" className="cc-card-title">
            Dasar
          </h2>
          {hasSource ? (
            <p className="cc-ss-muted">
              {projectName ? `Proyek: ${projectName}. ` : ''}Proyek dan prospek mengikuti{' '}
              {invoice.retainerId ? 'retainernya' : 'milestone yang ditagih'}, jadi tidak bisa diganti di sini.
            </p>
          ) : null}
          <BasisFields form={form} work={work} seeClients={seeClients} hasSource={hasSource} />
        </section>
        <Lines form={form} />
      </RecordFormView>
      <LeaveGuard when={isDirty} />
    </>
  );
}

function BasisFields({
  form,
  work,
  seeClients,
  isNew = false,
  hasSource = false,
}: {
  form: ReturnType<typeof useRecordForm<Values, Saved>>;
  work: ReturnType<typeof useClientWork>;
  seeClients: boolean;
  isNew?: boolean;
  hasSource?: boolean;
}) {
  const { leadId } = form.values;
  // Until the leads are there, the stored one still has to be in the list.
  const leads = leadId && !work.leads.some(([id]) => id === leadId) ? [[leadId, 'Prospek yang tersimpan'] as const, ...work.leads] : work.leads;
  return (
    <>
      {work.error ? <RefusalAlert refusal={work.error} onRetry={work.reload} /> : null}
      {hasSource ? null : (
        <div className="cc-form-pair cc-form-pair--roomy">
          <SelectField form={form} name="projectId" optional empty="Tanpa proyek" options={work.projects} />
          {seeClients ? (
            <SelectField
              form={form}
              name="leadId"
              optional
              empty={isNew ? 'Ikuti proyeknya' : 'Tanpa prospek'}
              options={leads}
            />
          ) : null}
        </div>
      )}
      <div className="cc-form-pair cc-form-pair--roomy">
        <SelectField form={form} name="model" optional empty={isNew ? 'Ikuti proyeknya' : 'Tanpa model'} options={MODEL_OPTIONS} />
        <SelectField
          form={form}
          name="locale"
          empty={isNew ? 'Ikuti bahasa klien' : undefined}
          options={optionsOf(LOCALE_LABELS)}
        />
      </div>
      <TextAreaField form={form} name="notes" optional hint="Ikut tercetak di invoice." />
    </>
  );
}
