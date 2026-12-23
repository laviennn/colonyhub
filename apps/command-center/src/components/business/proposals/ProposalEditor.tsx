'use client';

import { useEffect, useRef, useState } from 'react';
import {
  formatRupiah,
  monthlyDuration,
  ON_APPROVAL,
  type Model,
  type ProposalStatus,
  type UnitSlug,
} from '@colonyhub/content/business';
import type { ProposalRecord } from '@colonyhub/db';
import {
  CheckField,
  LeaveGuard,
  labelOf,
  LOCALE_LABELS,
  RecordFormView,
  SelectField,
  TextAreaField,
  TextField,
  UNIT_LABELS,
  useNotice,
  useRecordForm,
  type Fields,
} from '../shared';
import { ChangeBasisDialog, type BasisChange } from './ChangeBasisDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { moneyOf, toInput, valuesOf, type EditorValues } from './draft-form';
import { MODEL_LABELS } from './labels';
import { goToField, ProblemList } from './ProblemList';
import { PLACES, sendProblems } from './problems';
import { EditorSection, ExclusionRows, InstallmentRows, MilestoneRows, PriceRows, ScopeRows, type RowsProps } from './rows';
import { leftText, TotalsCard } from './TotalsCard';
import type { AsJson, ClientExtras, ProposalView } from './types';

type Proposal = ProposalView['proposal'];
type Notes = { messages: string[]; undo?: { before: BasisChange; after: BasisChange } };

/** Why a proposal can never be changed again. */
const FINAL: Partial<Record<ProposalStatus, string>> = {
  disetujui: 'Klien sudah menyetujui proposal ini, jadi isinya tidak bisa diubah lagi.',
  dibatalkan: 'Proposal ini sudah dibatalkan, jadi isinya tidak bisa diubah lagi.',
};
export const isFinal = (status: ProposalStatus) => FINAL[status] !== undefined;

/** What happened to a proposal that was sent, when it was not a colleague who changed it. */
const MEANWHILE: Partial<Record<ProposalStatus, string>> = {
  revisi: 'Klien baru saja meminta revisi',
  ditolak: 'Klien baru saja menolak proposal ini',
  kedaluwarsa: 'Masa berlaku proposal ini baru saja habis',
};

const editorValues = ({ draftJson, leadId, validUntil }: Proposal) => valuesOf({ draft: draftJson, leadId, validUntil });
const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A row of a list in the conflict notice: its text, and its amount when it has one. */
function describeRow(json: string): string {
  const { text, description, title, label, amount } = JSON.parse(json) as Record<string, string | undefined>;
  const name = text ?? description ?? title ?? label;
  return [name || '(tanpa teks)', amount && `Rp${amount}`].filter(Boolean).join(' ');
}
const ROWS = { show: describeRow, isLong: true };

/**
 * Changes a draft. It saves only when someone asks: every save is a new revision with an entry in the
 * audit log, and the first one after sending closes the link of the client.
 */
export function ProposalEditor({
  proposal: loaded,
  client,
  today,
  isAware,
  canSend,
  refused,
  onSaved,
  onSend,
  onDirty,
  onStop,
}: {
  proposal: Proposal;
  client: ClientExtras | null;
  today: string;
  /** Whether this person agreed that the next save closes the link of the client. */
  isAware: boolean;
  canSend: boolean;
  /** What the server missed when it was asked to send, by path. */
  refused: Record<string, string>;
  onSaved: () => void;
  /** Gets the revision that is stored and is what the screen shows. */
  onSend: (saved: AsJson<ProposalRecord>) => void;
  onDirty: (isDirty: boolean) => void;
  /** Leaves the editor without saving. Not used for a draft, which is always open. */
  onStop: () => void;
}) {
  const notify = useNotice();
  const [dialog, setDialog] = useState<'basis' | 'aware' | 'stop' | null>(null);
  const [notes, setNotes] = useState<Notes>({ messages: [] });
  const [asked, setAsked] = useState(0);
  const isSending = useRef(false);
  // The version whose link may be closed. A later one is another promise to the client.
  const agreedVersion = useRef(isAware ? loaded.currentVersion : null);
  // After a save it takes the page a moment to load the proposal again.
  const [saved, setSaved] = useState<Proposal | null>(null);
  const proposal = saved && saved.revision > loaded.revision ? saved : loaded;
  const url = `/api/business/proposals/${proposal.id}`;
  const leadTitles = Object.fromEntries(client?.leads.map(({ id, title }) => [id, title]) ?? []);

  const fields: Fields<EditorValues> = {
    title: { label: 'Judul proposal' },
    leadId: { label: 'Prospek', show: labelOf(leadTitles) },
    validUntil: { label: 'Berlaku sampai' },
    model: { label: 'Model', show: labelOf(MODEL_LABELS) },
    units: { label: 'Unit', show: labelOf(UNIT_LABELS) },
    locale: { label: 'Bahasa', show: labelOf(LOCALE_LABELS) },
    summary: { label: 'Ringkasan untuk klien' },
    scope: { label: PLACES.scope!, ...ROWS },
    exclusions: { label: PLACES.exclusions!, ...ROWS },
    lines: { label: PLACES.lines!, ...ROWS },
    milestones: { label: PLACES.milestones!, ...ROWS },
    installments: { label: PLACES.installments!, ...ROWS },
    monthly: { label: 'Ada tagihan bulanan' },
    'monthly.startsOn': { label: 'Mulai tanggal' },
    'monthly.months': { label: 'Lama (bulan)' },
    'monthly.issueDay': { label: 'Ditagih tiap tanggal' },
    assumptions: { label: 'Asumsi dan syarat' },
  };
  const form = useRecordForm<EditorValues, AsJson<ProposalRecord>>({
    fields,
    values: editorValues(proposal),
    revision: proposal.revision,
    url,
    toBody: (values) => toInput(values, proposal.clientId),
    latest: {
      url,
      read: ({ proposal: latest }: ProposalView) => {
        // All of it: its status decides what the next save does to the client.
        setSaved(latest);
        return { values: editorValues(latest), revision: latest.revision };
      },
    },
    onSaved: (next, sent) => {
      const stored = editorValues(next);
      const isComplete = isSame(sent, latestValues.current);
      form.accept(stored, next.revision, sent);
      setSaved(next);
      onSaved();
      if (isSending.current && isComplete) onSend(next);
      else notify('Draft tersimpan.');
    },
  });
  const { values } = form;
  const latestValues = useRef(values);
  latestValues.current = values;
  const isDirty = !isSame(values, form.stored);
  const { status } = proposal;
  const wasSent = status !== 'draft';

  useEffect(() => onDirty(isDirty), [onDirty, isDirty]);

  // Opened with a button that is gone now, and on a phone the form starts below the screen.
  useEffect(() => {
    if (agreedVersion.current !== null) goToField('title');
  }, []);

  // The page read something newer, and there is nothing typed here that it could replace.
  const { accept, revision } = form;
  useEffect(() => {
    if (proposal.revision <= revision! || isDirty || form.busy) return;
    accept(editorValues(proposal), proposal.revision, latestValues.current);
  }, [proposal, revision, isDirty, form.busy, accept]);

  // From the first time that something was missing, so the list also shows when all of it is solved.
  const hasList = asked > 0 || Object.keys(refused).length > 0;
  const problems = hasList ? { ...refused, ...sendProblems(values, today) } : {};
  const issues = { ...problems, ...form.issues };
  const shownForm = { ...form, issues };
  const money = moneyOf(values);

  const save = async () => {
    if (wasSent && agreedVersion.current !== proposal.currentVersion) return setDialog('aware');
    await form.submit();
    isSending.current = false;
  };
  const askToSend = () => {
    if (form.busy) return;
    if (Object.keys(sendProblems(values, today)).length > 0) return setAsked((count) => count + 1);
    if (!isDirty && !wasSent) return onSend(proposal);
    isSending.current = true;
    void save();
  };

  const set: RowsProps['set'] = (name, value) => form.set(name, value);
  const rows: RowsProps = { values, issues, set };
  const applyBasis = (change: BasisChange) => {
    for (const [name, value] of Object.entries(change)) form.set(name as keyof BasisChange, value);
  };
  const basisNow: BasisChange = {
    model: values.model,
    units: values.units,
    locale: values.locale,
    scope: values.scope,
    exclusions: values.exclusions,
  };
  const { undo } = notes;
  const canUndo = undo !== undefined && Object.entries(undo.after).every(([name, value]) => isSame(value, values[name as keyof BasisChange]));

  return (
    <>
      {wasSent && !isFinal(status) ? <SentBanner status={status} /> : null}
      <RecordFormView
        form={{ ...shownForm, submit: save }}
        label="Isi proposal"
        submitLabel="Simpan draft"
        onCancel={wasSent ? () => (isDirty ? setDialog('stop') : onStop()) : undefined}
        conflictReason={MEANWHILE[status]}
        closed={
          isFinal(status)
            ? `${FINAL[status]} Salin isian Anda jika masih diperlukan, lalu buat proposal baru.`
            : undefined
        }
        note={
          <div className="cc-save-note">
            <p className="cc-save-sums">
              {formatRupiah(money.once.total)}
              {money.monthly.total > 0 ? ` + ${formatRupiah(money.monthly.total)}/bulan` : ''}
              {money.left === 0 ? '' : `, sisa termin ${leftText(money)}`}
            </p>
            <p role="status">{isDirty ? 'Ada perubahan yang belum disimpan' : 'Semua perubahan tersimpan'}</p>
          </div>
        }
        actions={
          canSend ? (
            <button type="button" className="cc-btn cc-btn--lime" aria-disabled={form.busy} onClick={askToSend}>
              Kirim…
            </button>
          ) : null
        }
      >
        {hasList && !isFinal(status) ? (
          <ProblemList problems={problems} asked={asked} refused={refused} values={values} />
        ) : null}
        <div className="cc-proposal">
          <div className="cc-stack">
            <section className="cc-card cc-stack" aria-labelledby="proposal-basis">
              <h2 id="proposal-basis" className="cc-card-title">
                Dasar
              </h2>
              <TextField form={shownForm} name="title" inputProps={{ maxLength: 200 }} />
              <div className="cc-form-pair cc-form-pair--roomy">
                <TextField form={shownForm} name="validUntil" type="date" inputProps={{ min: today }} />
                {client ? (
                  <SelectField
                    form={shownForm}
                    name="leadId"
                    optional
                    empty="Tanpa prospek"
                    options={client.leads.map(({ id, title }) => [id, title] as const)}
                  />
                ) : null}
              </div>
              <div className="cc-basis">
                <p>
                  Model {MODEL_LABELS[values.model as Model]}, bahasa {LOCALE_LABELS[values.locale as 'id' | 'en']}.{' '}
                  {values.units.length > 0
                    ? `Unit: ${values.units.map((unit) => UNIT_LABELS[unit as UnitSlug]).join(', ')}.`
                    : 'Belum ada unit.'}
                </p>
                <button type="button" className="cc-btn cc-btn--ghost" onClick={() => setDialog('basis')}>
                  Ubah model atau unit
                </button>
              </div>
              {['units', 'model', 'locale'].map((name) =>
                issues[name] ? (
                  <p key={name} className="cc-ss-error">
                    {issues[name]}
                  </p>
                ) : null,
              )}
              <div role="status" className={notes.messages.length > 0 ? 'cc-alert cc-basis-notes' : 'cc-sr'}>
                {notes.messages.map((message) => (
                  <p key={message}>{message}</p>
                ))}
                {canUndo ? (
                  <button
                    type="button"
                    className="cc-btn cc-btn--ghost cc-btn--sm"
                    onClick={() => {
                      applyBasis(undo.before);
                      setNotes({ messages: ['Perubahan model, unit, dan bahasa dibatalkan.'] });
                    }}
                  >
                    Urungkan
                  </button>
                ) : null}
              </div>
            </section>
            <EditorSection part="summary">
              <TextAreaField form={shownForm} name="summary" optional rows={5} />
            </EditorSection>
            <ScopeRows {...rows} />
            <ExclusionRows {...rows} />
            <PriceRows {...rows} />
            <MilestoneRows
              {...rows}
              onReleased={(labels) => {
                if (labels.length === 0) return;
                notify(`Termin ${labels.map((label) => label || 'tanpa nama').join(', ')} sekarang ditagih saat disetujui.`);
              }}
            />
            <InstallmentRows {...rows} />
            <section className="cc-card cc-stack" aria-labelledby="proposal-monthly">
              <h2 id="proposal-monthly" className="cc-card-title">
                {PLACES.monthly}
              </h2>
              <CheckField form={shownForm} name="monthly" />
              {values.monthly ? (
                <div className="cc-row-fields">
                  <TextField
                    form={shownForm}
                    name="monthly.startsOn"
                    type="date"
                    optional
                    hint={`Jika kosong: ${ON_APPROVAL.id.toLowerCase()}.`}
                  />
                  <TextField
                    form={shownForm}
                    name="monthly.months"
                    optional
                    inputProps={{ inputMode: 'numeric', maxLength: 3 }}
                    hint={`Jika kosong: ${monthlyDuration(null, 'id').toLowerCase()}.`}
                  />
                  <TextField
                    form={shownForm}
                    name="monthly.issueDay"
                    inputProps={{ inputMode: 'numeric', maxLength: 2 }}
                    hint="1 sampai 31."
                  />
                </div>
              ) : null}
            </section>
            <EditorSection part="assumptions">
              <TextAreaField form={shownForm} name="assumptions" optional rows={5} />
            </EditorSection>
          </div>
          <aside className="cc-proposal-side">
            <TotalsCard money={money} />
          </aside>
        </div>
      </RecordFormView>

      <ChangeBasisDialog
        open={dialog === 'basis'}
        values={values}
        onClose={() => setDialog(null)}
        onApply={(change, messages) => {
          setDialog(null);
          if (isSame(change, basisNow)) return;
          applyBasis(change);
          setNotes({
            messages: ['Model, unit, atau bahasa diubah. Simpan draft untuk memakainya.', ...messages],
            undo: { before: basisNow, after: change },
          });
        }}
      />
      <EditSentDialog
        open={dialog === 'aware'}
        status={status}
        submitLabel="Simpan perubahan"
        onClose={() => {
          isSending.current = false;
          setDialog(null);
        }}
        onDone={() => {
          agreedVersion.current = proposal.currentVersion;
          setDialog(null);
          void save();
        }}
      />
      <ConfirmDialog
        open={dialog === 'stop'}
        title="Buang perubahan"
        submitLabel="Buang perubahan"
        isDanger
        onClose={() => setDialog(null)}
        onDone={onStop}
      >
        <p>Perubahan yang belum disimpan akan hilang. Proposal dan tautan klien tetap seperti sekarang.</p>
      </ConfirmDialog>
      <LeaveGuard when={isDirty} />
    </>
  );
}

/** Stays above the form until the first save, because the agreement may be a while ago by then. */
function SentBanner({ status }: { status: ProposalStatus }) {
  return (
    <p className="cc-alert cc-alert--error">
      {status === 'terkirim' ? (
        <>
          <strong>Proposal ini sudah dikirim.</strong> Begitu Anda menyimpan, tautan yang dipegang klien berhenti
          berfungsi dan versi baru harus dikirim.
        </>
      ) : (
        <>
          <strong>Menyimpan membuat proposal ini menjadi draft lagi.</strong> Tautan yang lama ditutup dan versi baru
          harus dikirim.
        </>
      )}
    </p>
  );
}

/** Asks before the first change of a proposal that the client already has. */
export function EditSentDialog({
  status,
  ...props
}: {
  open: boolean;
  status: ProposalStatus;
  submitLabel: string;
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <ConfirmDialog title="Ubah proposal yang sudah dikirim" {...props}>
      <p>
        {status === 'terkirim'
          ? 'Klien masih memegang tautan ke versi ini. Begitu perubahan Anda disimpan, tautan itu berhenti berfungsi dan klien tidak bisa menjawab lagi.'
          : 'Begitu perubahan Anda disimpan, proposal ini menjadi draft lagi dan tautan yang lama ditutup.'}
      </p>
      <p>Setelah itu, kirim versi baru supaya klien mendapat tautan baru.</p>
    </ConfirmDialog>
  );
}
