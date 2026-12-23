'use client';

import { useEffect, useRef, useState } from 'react';
import {
  formatRupiah,
  monthlyDuration,
  ON_APPROVAL,
  plural,
  type ProposalStatus,
} from '@colonyhub/content/business';
import type { ProposalRecord } from '@colonyhub/db';
import {
  CheckField,
  ChoiceField,
  LeaveGuard,
  labelOf,
  optionsOf,
  LOCALE_LABELS,
  RecordFormView,
  SelectField,
  TextAreaField,
  TextField,
  useNotice,
  useRecordForm,
  type Fields,
} from '../shared';
import { ConfirmDialog } from './ConfirmDialog';
import { FillFromUnitsDialog } from './FillFromUnitsDialog';
import { moneyOf, toInput, valuesOf, type EditorValues } from './draft-form';
import { MODEL_LABELS } from './labels';
import { goToField, ProblemList } from './ProblemList';
import { addPublished } from './published';
import { PLACES, sendProblems } from './problems';
import { EditorSection, ExclusionRows, InstallmentRows, MilestoneRows, PriceRows, ScopeRows, type RowsProps } from './rows';
import { leftText, TotalsCard } from './TotalsCard';
import type { AsJson, ClientExtras, ProposalView } from './types';

type Proposal = ProposalView['proposal'];

/** Why a proposal can never be changed again. */
const FINAL: Partial<Record<ProposalStatus, string>> = {
  disetujui: 'The client has approved this proposal, so it can no longer be changed.',
  dibatalkan: 'This proposal is cancelled, so it can no longer be changed.',
};
export const isFinal = (status: ProposalStatus) => FINAL[status] !== undefined;

/** What happened to a proposal that was sent, when it was not a colleague who changed it. */
const MEANWHILE: Partial<Record<ProposalStatus, string>> = {
  revisi: 'The client has just asked for changes',
  ditolak: 'The client has just declined this proposal',
  kedaluwarsa: 'This proposal has just expired',
};

const editorValues = ({ draftJson, leadId, validUntil }: Proposal) => valuesOf({ draft: draftJson, leadId, validUntil });
const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A row of a list in the conflict notice: its text, and its amount when it has one. */
function describeRow(json: string): string {
  const { text, description, title, label, amount } = JSON.parse(json) as Record<string, string | undefined>;
  const name = text ?? description ?? title ?? label;
  return [name || '(no text)', amount && `Rp${amount}`].filter(Boolean).join(' ');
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
  const [dialog, setDialog] = useState<'fill' | 'aware' | 'stop' | null>(null);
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
    title: { label: 'Proposal title' },
    leadId: { label: 'Lead', show: labelOf(leadTitles) },
    validUntil: { label: 'Valid until' },
    model: { label: 'Model', show: labelOf(MODEL_LABELS) },
    locale: { label: 'Language', show: labelOf(LOCALE_LABELS) },
    summary: { label: 'Summary for the client' },
    headings: { label: 'Scope headings', ...ROWS },
    scope: { label: PLACES.scope!, ...ROWS },
    exclusions: { label: PLACES.exclusions!, ...ROWS },
    lines: { label: PLACES.lines!, ...ROWS },
    milestones: { label: PLACES.milestones!, ...ROWS },
    installments: { label: PLACES.installments!, ...ROWS },
    monthly: { label: 'Has monthly billing' },
    'monthly.startsOn': { label: 'Start date' },
    'monthly.months': { label: 'Length (months)' },
    'monthly.issueDay': { label: 'Billed each month on day' },
    assumptions: { label: 'Assumptions and terms' },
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
      else notify('Draft saved.');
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

  return (
    <>
      {wasSent && !isFinal(status) ? <SentBanner status={status} /> : null}
      <RecordFormView
        form={{ ...shownForm, submit: save }}
        label="Proposal content"
        submitLabel="Save draft"
        onCancel={wasSent ? () => (isDirty ? setDialog('stop') : onStop()) : undefined}
        conflictReason={MEANWHILE[status]}
        closed={
          isFinal(status)
            ? `${FINAL[status]} Copy what you typed if you still need it, then create a new proposal.`
            : undefined
        }
        note={
          <div className="cc-save-note">
            <p className="cc-save-sums">
              {formatRupiah(money.once.total)}
              {money.monthly.total > 0 ? ` + ${formatRupiah(money.monthly.total)}/month` : ''}
              {money.left === 0 ? '' : `, installments left ${leftText(money)}`}
            </p>
            <p role="status">{isDirty ? 'There are unsaved changes' : 'All changes saved'}</p>
          </div>
        }
        actions={
          canSend ? (
            <button type="button" className="cc-btn cc-btn--lime" aria-disabled={form.busy} onClick={askToSend}>
              Send…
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
                Basics
              </h2>
              <TextField form={shownForm} name="title" inputProps={{ maxLength: 200 }} />
              <div className="cc-form-pair cc-form-pair--roomy">
                <TextField form={shownForm} name="validUntil" type="date" inputProps={{ min: today }} />
                {client ? (
                  <SelectField
                    form={shownForm}
                    name="leadId"
                    optional
                    empty="No lead"
                    options={client.leads.map(({ id, title }) => [id, title] as const)}
                  />
                ) : null}
              </div>
              <ChoiceField form={shownForm} name="model" options={optionsOf(MODEL_LABELS)} />
              <ChoiceField
                form={shownForm}
                name="locale"
                options={optionsOf(LOCALE_LABELS)}
                hint="Changes the fixed texts and dates of the document. What you write is never translated."
              />
            </section>
            <EditorSection part="summary">
              <TextAreaField form={shownForm} name="summary" optional rows={5} />
            </EditorSection>
            <ScopeRows {...rows} onFill={() => setDialog('fill')} />
            <ExclusionRows {...rows} />
            <PriceRows {...rows} />
            <MilestoneRows
              {...rows}
              onReleased={(labels) => {
                if (labels.length === 0) return;
                notify(`Now billed on approval: ${labels.map((label) => label || 'unnamed').join(', ')}.`);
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
                    hint={`If empty: ${ON_APPROVAL.en.toLowerCase()}.`}
                  />
                  <TextField
                    form={shownForm}
                    name="monthly.months"
                    optional
                    inputProps={{ inputMode: 'numeric', maxLength: 3 }}
                    hint={`If empty: ${monthlyDuration(null, 'en').toLowerCase()}.`}
                  />
                  <TextField
                    form={shownForm}
                    name="monthly.issueDay"
                    inputProps={{ inputMode: 'numeric', maxLength: 2 }}
                    hint="1 to 31."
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

      <FillFromUnitsDialog
        open={dialog === 'fill'}
        locale={values.locale}
        onClose={() => setDialog(null)}
        onFill={(published) => {
          setDialog(null);
          const filled = addPublished(values, published);
          const count = filled.scope.length - values.scope.length;
          set('headings', filled.headings);
          set('scope', filled.scope);
          set('exclusions', filled.exclusions);
          notify(count > 0 ? `${plural(count, 'row')} added to the scope.` : 'These rows are in the scope already.');
        }}
      />
      <EditSentDialog
        open={dialog === 'aware'}
        status={status}
        submitLabel="Save changes"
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
        title="Discard changes"
        submitLabel="Discard changes"
        isDanger
        onClose={() => setDialog(null)}
        onDone={onStop}
      >
        <p>Unsaved changes will be lost. The proposal and the link of the client stay as they are.</p>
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
          <strong>This proposal has been sent.</strong> As soon as you save, the link the client has stops working and a new version must be sent.
        </>
      ) : (
        <>
          <strong>Saving turns this proposal back into a draft.</strong> The old link is closed and a new version must be sent.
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
    <ConfirmDialog title="Edit a sent proposal" {...props}>
      <p>
        {status === 'terkirim'
          ? 'The client still has a link to this version. As soon as your changes are saved, that link stops working and the client can no longer answer.'
          : 'As soon as your changes are saved, this proposal becomes a draft again and the old link is closed.'}
      </p>
      <p>After that, send the new version so that the client gets a new link.</p>
    </ConfirmDialog>
  );
}
