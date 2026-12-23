'use client';

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { fill, type ReviewDecision } from '@colonyhub/content/business';
import type { RecordedAnswer } from '@/lib/review';
import type { FormCopy } from './copy';
import { reviewEndpoint } from './OpenedMark';

const DECISIONS: ReviewDecision[] = ['setuju', 'revisi', 'tolak'];
const MAX_NAME = 120;
const MAX_NOTE = 2000;
const ANSWER_LIMIT_MS = 20_000;

type Notice = 'sent' | 'repeated' | 'other';
type Recorded = { answer: RecordedAnswer; notice?: Notice; unsent?: string | null };

const AnswerContext = createContext<{ recorded: Recorded | null; record: (recorded: Recorded) => void } | null>(null);

function useAnswer() {
  const answer = useContext(AnswerContext);
  if (!answer) throw new Error('This belongs inside an AnswerProvider.');
  return answer;
}

/** Keeps the answer on record, so that the top of the page and the form always say the same. */
export function AnswerProvider({ recorded, children }: { recorded: RecordedAnswer | null; children: React.ReactNode }) {
  const [current, record] = useState<Recorded | null>(recorded && { answer: recorded });
  return <AnswerContext.Provider value={{ recorded: current, record }}>{children}</AnswerContext.Provider>;
}

/** Whether there is an answer already, and the way to it. */
export function AnswerStatus({
  waiting,
  toAnswer,
  toResult,
  results,
}: {
  waiting: string;
  toAnswer: string;
  toResult: string;
  results: FormCopy['results'];
}) {
  const { recorded } = useAnswer();
  return (
    <div className="rv-status">
      <p>{recorded ? `${results[recorded.answer.decision].heading}.` : waiting}</p>
      <a className={recorded ? 'rv-link' : 'btn btn--lime'} href="#answer">
        {recorded ? toResult : toAnswer}
      </a>
    </div>
  );
}

/**
 * What an approval says besides yes. It is asked once that answer is chosen, and becomes the `payload`.
 * Only data, so that the page can hand it over from the server.
 */
export type ExtraField = { name: string; label: string; /** In the list to check before sending. */ term: string } & (
  | { kind: 'choice'; error: string; options: { value: boolean; label: string; hint: string }[] }
  | { kind: 'consent'; error: string; hint: string }
  | { kind: 'text'; hint?: string; rows?: number; autoComplete?: string; max: number; tooLong: string; /** Left out when the field is optional. */ min?: { length: number; error: string } }
);

type Draft = { decision: ReviewDecision; name: string; note: string; extras: Record<string, string> };
type Errors = Record<string, string | undefined>;

const isRunning = () => true;
const isNotRunning = () => false;
const never = () => () => {};

/**
 * The answer to a document with one item: fill in, check, send, read what is on record.
 *
 * The fields belong to the browser and stay in the page from the first step to the last, so nothing that
 * was typed gets lost, also not when it was typed before this script had started.
 */
export function DecisionForm({
  itemRef,
  copy,
  subject,
  decisions = DECISIONS,
  extras = [],
  nameKey,
  hasApprovalNote = true,
}: {
  itemRef: string;
  copy: FormCopy;
  /** What the answer is about, to read once more before it is sent. */
  subject: { term: string; text: string }[];
  /** The answers this kind of document can get. */
  decisions?: ReviewDecision[];
  extras?: ExtraField[];
  /** When the payload has the name too: the key for it, so that nobody types their name twice. */
  nameKey?: string;
  /** Whether an approval can come with a message. */
  hasApprovalNote?: boolean;
}) {
  const { recorded, record } = useAnswer();
  // Until the script runs, a press on the button could only reload the page.
  const canRun = useSyncExternalStore(never, isRunning, isNotRunning);
  const [choice, setChoice] = useState<ReviewDecision | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [draft, setDraft] = useState<Draft | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [failure, setFailure] = useState<{ text: string; isFinal: boolean } | null>(null);
  /** An earlier attempt may have been stored. Only an answer from the server that is on record ends this. */
  const [isInDoubt, setIsInDoubt] = useState(false);
  const isBusy = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const section = useRef<HTMLElement>(null);
  const confirmHeading = useRef<HTMLHeadingElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const failureText = useRef<HTMLParagraphElement>(null);
  const justSent = Boolean(recorded?.notice);

  // The browser may have kept a choice from before, or taken one while the script was loading.
  useEffect(() => setChoice(form.current ? read(form.current).decision : null), []);

  /** Moves the reader to the next step. The browser would scroll to where it is before the steps resize. */
  const goTo = (target: HTMLElement | null) => {
    target?.focus({ preventScroll: true });
    section.current?.scrollIntoView({ block: 'start' });
  };
  useEffect(() => {
    if (isChecking) goTo(confirmHeading.current);
  }, [isChecking]);
  useEffect(() => {
    if (justSent) goTo(resultHeading.current);
  }, [justSent]);
  // The button that was pressed is gone then.
  useEffect(() => {
    if (failure?.isFinal) failureText.current?.focus();
  }, [failure]);

  function show(found: Errors) {
    setErrors(found);
    const first = found.choice ? 'decision' : ([...extras.map(({ name }) => name), 'name', 'note'].find((name) => found[name]) ?? 'note');
    form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  }

  function check(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { decision, name, note: typedNote } = read(event.currentTarget);
    const found: Errors = {};
    if (!decision) found.choice = copy.errors.choice;
    const isApproval = decision === 'setuju';
    const typed: Record<string, string> = {};
    for (const field of isApproval ? extras : []) {
      const value = readText(event.currentTarget, field.name);
      typed[field.name] = value;
      if (field.kind !== 'text') found[field.name] = value ? undefined : field.error;
      else if (field.min && value.length < field.min.length) found[field.name] = field.min.error;
      else if (value.length > field.max) found[field.name] = fill(field.tooLong, { length: grouped(value.length) });
    }
    // What is typed in a field that is closed stays there, but does not go along.
    const note = isApproval && !hasApprovalNote ? '' : typedNote;
    if (!name) found.name = copy.errors.name;
    else if (name.length > MAX_NAME) found.name = copy.errors.nameTooLong;
    if (decision && decision !== 'setuju' && !note) found.note = copy.errors.note[decision];
    else if (note.length > MAX_NOTE) found.note = fill(copy.errors.noteTooLong, { length: grouped(note.length) });
    if (!decision || Object.values(found).some(Boolean)) return show(found);
    setErrors({});
    setFailure(null);
    setDraft({ decision, name, note, extras: typed });
    setIsChecking(true);
  }

  /** Drawn at once, because the fields cannot take the focus while the other step is open. */
  function goBack() {
    flushSync(() => {
      setIsChecking(false);
      setFailure(null);
    });
    form.current?.querySelector<HTMLElement>('[name="decision"]:checked')?.focus({ preventScroll: true });
    section.current?.scrollIntoView({ block: 'start' });
  }

  async function send() {
    // A ref, because a second press can come before the button is drawn again.
    if (!draft || isBusy.current) return;
    isBusy.current = true;
    setIsSending(true);
    setFailure(null);
    const outcome = await submit(itemRef, draft, draft.decision === 'setuju' && extras.length > 0 ? payloadOf(extras, draft, nameKey) : null);
    isBusy.current = false;
    setIsSending(false);
    if (outcome.kind === 'recorded') {
      const { answer, notice } = outcome;
      return record({ answer, notice, unsent: notice === 'other' ? draft.note : null });
    }
    if (outcome.kind === 'invalid') {
      const found: Errors = {};
      for (const field of ['name', 'note']) {
        if (outcome.fields.some((path) => path.split('.').includes(field))) found[field] = copy.errors.unreadable;
      }
      if (Object.keys(found).length > 0) {
        goBack();
        return show(found);
      }
    }
    if (outcome.kind === 'unknown') {
      setIsInDoubt(true);
      return setFailure({ text: copy.failures.unknown, isFinal: false });
    }
    const texts = isInDoubt ? copy.inDoubt : copy.failures;
    if (outcome.kind === 'limited') {
      setFailure({ text: fill(texts.limited, { minutes: Math.ceil(outcome.seconds / 60) }), isFinal: false });
    } else setFailure({ text: outcome.kind === 'closed' ? texts.closed : texts.refused, isFinal: true });
  }

  const fallback = (
    <p className="rv-hint">
      {copy.fallback}{' '}
      <a className="rv-link" href="#contact">
        {copy.contactLink}
      </a>
    </p>
  );

  if (recorded) {
    const { answer, notice, unsent } = recorded;
    const { heading, by, after } = copy.results[answer.decision];
    return (
      <section ref={section} id="answer" className="rv-answer" aria-labelledby="answer-heading">
        {notice ? (
          <p className="rv-notice-line" data-kind={notice}>
            {copy.notices[notice]}
          </p>
        ) : null}
        <h2 id="answer-heading" ref={resultHeading} tabIndex={-1}>
          {heading}
        </h2>
        <p>
          {by} <strong>{answer.name}</strong>, {answer.when}.
        </p>
        {answer.note ? <Quote title={copy.resultNote}>{answer.note}</Quote> : null}
        {notice === 'other' ? null : <p>{after}</p>}
        {unsent ? <Quote title={copy.unsent}>{unsent}</Quote> : null}
        {notice === 'other' ? (
          <a className="rv-link" href="#contact">
            {copy.contactLink}
          </a>
        ) : null}
      </section>
    );
  }

  const problems = Object.values(errors).filter(Boolean).length;
  const described = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(' ') || undefined;
  const hasNote = choice !== null && choice !== 'setuju';
  const noteField = (
    <div className="rv-field">
      <label htmlFor="answer-note">{copy.note[choice ?? 'setuju']}</label>
      <textarea
        id="answer-note"
        name="note"
        rows={4}
        required={choice === 'revisi' || choice === 'tolak'}
        aria-invalid={Boolean(errors.note)}
        aria-describedby={described(choice !== null && choice !== 'setuju' && 'note-hint', errors.note && 'note-error')}
      />
      {choice !== null && choice !== 'setuju' ? (
        <p id="note-hint" className="rv-hint">
          {copy.noteHint}
        </p>
      ) : null}
      {errors.note ? (
        <p id="note-error" className="rv-error">
          {errors.note}
        </p>
      ) : null}
    </div>
  );
  return (
    <section ref={section} id="answer" className="rv-answer" aria-labelledby="answer-heading">
      <h2 id="answer-heading">{copy.heading}</h2>
      <noscript>
        <p className="rv-error">{copy.noScript}</p>
      </noscript>

      <div className={isChecking ? 'rv-step is-closed' : 'rv-step'} inert={isChecking}>
        <form ref={form} onSubmit={check} noValidate>
          <p>{copy.intro}</p>
          {isInDoubt ? <p className="rv-notice-line">{copy.inDoubt.note}</p> : null}
          <fieldset>
            <legend>{copy.legend}</legend>
            {decisions.map((decision) => (
              <label key={decision} className="rv-choice">
                <input
                  type="radio"
                  name="decision"
                  value={decision}
                  aria-describedby={described(`hint-${decision}`, errors.choice && 'choice-error')}
                  onChange={() => {
                    setChoice(decision);
                    setErrors(({ name }) => ({ name }));
                  }}
                />
                <span>
                  <strong>{copy.choices[decision].label}</strong>
                  <span id={`hint-${decision}`}>{copy.choices[decision].hint}</span>
                </span>
              </label>
            ))}
            {errors.choice ? (
              <p id="choice-error" className="rv-error">
                {errors.choice}
              </p>
            ) : null}
          </fieldset>

          {extras.length > 0 ? (
            <div className={choice === 'setuju' ? 'rv-step rv-extras' : 'rv-step rv-extras is-closed'} inert={choice !== 'setuju'}>
              <div>
                {extras.map((field) => (
                  <Extra key={field.name} field={field} error={errors[field.name]} />
                ))}
              </div>
            </div>
          ) : null}

          <div className="rv-field">
            <label htmlFor="answer-name">{copy.name}</label>
            <input
              id="answer-name"
              name="name"
              type="text"
              autoComplete="name"
              required
              aria-invalid={Boolean(errors.name)}
              aria-describedby={described('name-hint', errors.name && 'name-error')}
            />
            <p id="name-hint" className="rv-hint">
              {copy.nameHint}
            </p>
            {errors.name ? (
              <p id="name-error" className="rv-error">
                {errors.name}
              </p>
            ) : null}
          </div>

          {hasApprovalNote ? (
            noteField
          ) : (
            <div className={hasNote ? 'rv-step rv-extras' : 'rv-step rv-extras is-closed'} inert={!hasNote}>
              {noteField}
            </div>
          )}

          <div role="alert">
            {problems > 0 ? (
              <p className="rv-error">
                {fill(problems === 1 ? copy.errorSummary.one : copy.errorSummary.many, { count: problems })}
              </p>
            ) : null}
          </div>
          <button type="submit" className="btn btn--lime btn--lg" disabled={!canRun}>
            {copy.check}
          </button>
          {fallback}
        </form>
      </div>

      <div className={isChecking ? 'rv-step' : 'rv-step is-closed'} inert={!isChecking}>
        {draft ? (
          <div className="rv-confirm" role="group" aria-labelledby="confirm-heading">
            <h3 id="confirm-heading" ref={confirmHeading} tabIndex={-1}>
              {copy.confirmHeading}
            </h3>
            <dl>
              {[
                { term: copy.confirmTerms.answer, text: copy.choices[draft.decision].label },
                ...subject,
                ...(draft.decision === 'setuju' ? extras : []).flatMap((field) => {
                  const text = shownExtra(field, draft.extras[field.name] ?? '');
                  return text ? [{ term: field.term, text }] : [];
                }),
                { term: copy.confirmTerms.name, text: draft.name },
                ...(draft.note ? [{ term: copy.confirmTerms.note, text: draft.note }] : []),
              ].map(({ term, text }) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
            <p>{copy.meaning[draft.decision]}</p>
            <div role="alert">
              {failure ? (
                <p ref={failureText} tabIndex={-1} className="rv-error">
                  {failure.text}
                </p>
              ) : null}
            </div>
            <div className="rv-buttons">
              {failure?.isFinal ? (
                <a className="btn btn--lime btn--lg" href="#contact">
                  {copy.contactLink}
                </a>
              ) : (
                // Not disabled while it sends, because that would take the focus away.
                <button type="button" className="btn btn--lime btn--lg" aria-disabled={isSending} onClick={send}>
                  {isSending ? copy.sending : copy.send[draft.decision]}
                </button>
              )}
              <button type="button" className="btn rv-back" disabled={isSending} onClick={goBack}>
                {copy.back}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Quote({ title, children }: { title: string; children: string }) {
  return (
    <figure className="rv-quote">
      <figcaption>{title}</figcaption>
      <blockquote>{children}</blockquote>
    </figure>
  );
}

function Extra({ field, error }: { field: ExtraField; error: string | undefined }) {
  const { name, label } = field;
  const id = `answer-${name}`;
  const errorText = error ? (
    <p id={`${id}-error`} className="rv-error">
      {error}
    </p>
  ) : null;
  if (field.kind === 'choice') {
    return (
      <fieldset>
        <legend>{label}</legend>
        {field.options.map((option) => (
          <label key={String(option.value)} className="rv-choice">
            <input
              type="radio"
              name={name}
              value={String(option.value)}
              aria-describedby={error ? `${id}-${option.value} ${id}-error` : `${id}-${option.value}`}
            />
            <span>
              <strong>{option.label}</strong>
              <span id={`${id}-${option.value}`}>{option.hint}</span>
            </span>
          </label>
        ))}
        {errorText}
      </fieldset>
    );
  }
  const describedBy = [field.hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  if (field.kind === 'consent') {
    return (
      <div className="rv-consent">
        <label className="rv-choice">
          <input type="checkbox" name={name} value="true" required aria-invalid={Boolean(error)} aria-describedby={describedBy} />
          <span>
            <strong>{label}</strong>
            <span id={`${id}-hint`}>{field.hint}</span>
          </span>
        </label>
        {errorText}
      </div>
    );
  }
  const control = {
    id,
    name,
    required: field.min !== undefined,
    'aria-invalid': Boolean(error),
    'aria-describedby': describedBy,
  };
  return (
    <div className="rv-field">
      <label htmlFor={id}>{label}</label>
      {field.rows ? (
        <textarea {...control} rows={field.rows} />
      ) : (
        <input {...control} type="text" autoComplete={field.autoComplete ?? 'off'} />
      )}
      {field.hint ? (
        <p id={`${id}-hint`} className="rv-hint">
          {field.hint}
        </p>
      ) : null}
      {errorText}
    </div>
  );
}

function shownExtra(field: ExtraField, value: string): string {
  if (field.kind === 'choice') return field.options.find((option) => String(option.value) === value)?.label ?? '';
  return field.kind === 'consent' ? field.label : value;
}

const payloadOf = (extras: ExtraField[], draft: Draft, nameKey: string | undefined) => ({
  ...(nameKey && { [nameKey]: draft.name }),
  ...Object.fromEntries(
    extras.map(({ kind, name }) => {
      const value = draft.extras[name] ?? '';
      return [name, kind === 'text' ? value || null : value === 'true'];
    }),
  ),
});

function readText(form: HTMLFormElement, name: string): string {
  return String(new FormData(form).get(name) ?? '').trim().replace(/\r\n?/g, '\n');
}

function read(form: HTMLFormElement) {
  const chosen = readText(form, 'decision');
  return {
    decision: DECISIONS.find((decision) => decision === chosen) ?? null,
    name: readText(form, 'name'),
    note: readText(form, 'note'),
  };
}

const grouped = (value: number) => value.toLocaleString(document.documentElement.lang);

type Outcome =
  | { kind: 'recorded'; answer: RecordedAnswer; notice: Notice }
  | { kind: 'invalid'; fields: string[] }
  | { kind: 'limited'; seconds: number }
  | { kind: 'closed' | 'refused' | 'unknown' };

/** `unknown` is every case in which the answer may have been stored. Sending the same again is safe. */
async function submit(itemRef: string, { decision, name, note }: Draft, payload: object | null): Promise<Outcome> {
  // By hand, because AbortSignal.timeout is missing on phones that are a few years old.
  const waiting = new AbortController();
  const timer = setTimeout(() => waiting.abort(), ANSWER_LIMIT_MS);
  try {
    const response = await fetch(reviewEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, decisions: [{ itemRef, decision, note: note || null, ...(payload && { payload }) }] }),
      signal: waiting.signal,
    });
    if (response.status >= 500) return { kind: 'unknown' };
    const body = await response.json();
    if (response.ok) {
      const answer = (body.recorded as RecordedAnswer[]).find((item) => item.itemRef === itemRef);
      const status = (body.results as { itemRef: string; status: string }[]).find((item) => item.itemRef === itemRef)?.status;
      if (!answer) return { kind: 'unknown' };
      return { kind: 'recorded', answer, notice: status === 'tersimpan' ? 'sent' : status === 'diulang' ? 'repeated' : 'other' };
    }
    if (response.status === 404) return { kind: 'closed' };
    if (response.status === 429) return { kind: 'limited', seconds: Number(body.retryAfterSeconds) || 60 };
    if (response.status === 400) return { kind: 'invalid', fields: body.fields ?? [] };
    return { kind: 'refused' };
  } catch {
    return { kind: 'unknown' };
  } finally {
    clearTimeout(timer);
  }
}
