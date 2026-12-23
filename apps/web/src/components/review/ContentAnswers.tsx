'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { fill } from '@colonyhub/content/business';
import type { RecordedAnswer } from '@/lib/review';
import type { ContentCopy, FormCopy } from './copy';
import { Quote } from './DecisionForm';
import { deliverAnswers, MAX_NAME, MAX_NOTE } from './deliver-answers';

type Item = {
  itemRef: string;
  title: string;
  caption: string | null;
  assetUrl: string | null;
  /** The channel and the format, in words. */
  place: string;
  date: string;
};
type Decision = 'setuju' | 'revisi';
/** The note stays when the choice changes, so nothing typed gets lost. */
type Draft = { decision: Decision | null; note: string };

const DECISIONS: Decision[] = ['setuju', 'revisi'];
const EMPTY: Draft = { decision: null, note: '' };
const without = (errors: Record<string, string>, ...names: string[]) =>
  Object.fromEntries(Object.entries(errors).filter(([name]) => !names.includes(name)));
const never = () => () => {};
const noteOf = ({ decision, note }: Draft) => (decision === 'revisi' ? note.trim().replace(/\r\n?/g, '\n') : '');

/**
 * All items with the choice at each, and one button that sends what was chosen. What was typed stays in the
 * page whatever the server says; only an answer that is on record takes its place.
 */
export function ContentAnswers({
  items,
  openRefs,
  answers,
  copy,
  form: formCopy,
}: {
  items: Item[];
  openRefs: string[];
  answers: RecordedAnswer[];
  copy: ContentCopy;
  form: FormCopy;
}) {
  // Until the script runs the fields are off, so nothing can be typed that it would not know about.
  const canRun = useSyncExternalStore(never, () => true, () => false);
  const [recorded, setRecorded] = useState(answers);
  const [closed, setClosed] = useState(() => items.map(({ itemRef }) => itemRef).filter((ref) => !openRefs.includes(ref)));
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [name, setName] = useState(answers.at(-1)?.name ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<{ text: string; isFinal: boolean } | null>(null);
  /** An earlier attempt may have been stored, so nothing here may say that it was not. */
  const [isInDoubt, setIsInDoubt] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [notices, setNotices] = useState<string[]>([]);
  const isBusy = useRef(false);
  const root = useRef<HTMLFormElement>(null);
  const noticeBox = useRef<HTMLDivElement>(null);

  const answerOf = (itemRef: string) => recorded.find((answer) => answer.itemRef === itemRef);
  const draftOf = (itemRef: string) => drafts[itemRef] ?? EMPTY;
  const open = items.filter(({ itemRef }) => !answerOf(itemRef) && !closed.includes(itemRef));
  const chosen = open.filter(({ itemRef }) => draftOf(itemRef).decision !== null);
  const countOf = (decision: Decision) => chosen.filter(({ itemRef }) => draftOf(itemRef).decision === decision).length;
  const hasUnsent = open.some(({ itemRef }) => draftOf(itemRef).decision !== null || draftOf(itemRef).note.trim() !== '');

  useEffect(() => {
    if (!hasUnsent) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [hasUnsent]);
  useEffect(() => {
    if (notices.length > 0) noticeBox.current?.focus();
  }, [notices]);

  const change = (itemRef: string, change: Partial<Draft>) => {
    setDrafts((current) => ({ ...current, [itemRef]: { ...(current[itemRef] ?? EMPTY), ...change } }));
    setErrors((current) => without(current, itemRef, 'nothing'));
  };
  const show = (found: Record<string, string>) => {
    setErrors(found);
    const first = open.find(({ itemRef }) => found[itemRef]);
    const field = first ? `note-${first.itemRef}` : found.name ? 'answer-name' : null;
    const target = field ? document.getElementById(field) : root.current?.querySelector<HTMLElement>('input[type="radio"]');
    target?.focus();
  };

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (isBusy.current) return;
    const sender = name.trim();
    const sent = chosen.map(({ itemRef, title }) => ({ itemRef, title, decision: draftOf(itemRef).decision!, note: noteOf(draftOf(itemRef)) }));
    const found: Record<string, string> = {};
    if (sent.length === 0) found.nothing = copy.errors.nothing;
    for (const { itemRef, decision, note } of sent) {
      if (decision === 'revisi' && !note) found[itemRef] = copy.errors.note;
      else if (note.length > MAX_NOTE) {
        found[itemRef] = fill(formCopy.errors.noteTooLong, { length: note.length.toLocaleString(document.documentElement.lang) });
      }
    }
    if (!sender) found.name = formCopy.errors.name;
    else if (sender.length > MAX_NAME) found.name = formCopy.errors.nameTooLong;
    if (Object.keys(found).length > 0) return show(found);

    isBusy.current = true;
    setIsSending(true);
    setFailure(null);
    setErrors({});
    const delivery = await deliverAnswers(
      sender,
      sent.map(({ itemRef, decision, note }) => ({ itemRef, decision, note: note || null })),
    );
    isBusy.current = false;
    setIsSending(false);

    if (delivery.kind === 'recorded') {
      const titlesOf = (status: string) => {
        const refs = delivery.results.filter((result) => result.status === status).map(({ itemRef }) => itemRef);
        return sent.filter(({ itemRef }) => refs.includes(itemRef)).map(({ title }) => title);
      };
      const stored = [...titlesOf('tersimpan'), ...titlesOf('diulang')].length;
      const gone = titlesOf('closed');
      const other = titlesOf('already_decided');
      setRecorded(delivery.recorded);
      setClosed((current) => [
        ...current,
        ...delivery.results.filter(({ status }) => status === 'closed').map(({ itemRef }) => itemRef),
      ]);
      setIsInDoubt(false);
      return setNotices([
        ...(stored > 0 ? [fill(copy.notices.stored, { count: stored })] : []),
        ...(gone.length > 0 ? [fill(copy.notices.closed, { titles: gone.join(', ') })] : []),
        ...(other.length > 0 ? [fill(copy.notices.other, { titles: other.join(', ') })] : []),
      ]);
    }
    if (delivery.kind === 'invalid') {
      const unreadable: Record<string, string> = {};
      for (const path of delivery.fields) {
        const [part, index] = path.split('.');
        if (part === 'name') unreadable.name = formCopy.errors.unreadable;
        const item = part === 'decisions' ? sent[Number(index)] : undefined;
        if (item) unreadable[item.itemRef] = formCopy.errors.unreadable;
      }
      if (Object.keys(unreadable).length > 0) return show(unreadable);
    }
    if (delivery.kind === 'unknown') {
      setIsInDoubt(true);
      return setFailure({ text: formCopy.failures.unknown, isFinal: false });
    }
    const texts = isInDoubt ? copy.inDoubt : copy.failures;
    if (delivery.kind === 'limited') {
      return setFailure({ text: fill(texts.limited, { minutes: Math.ceil(delivery.seconds / 60) }), isFinal: false });
    }
    setFailure({ text: delivery.kind === 'closed' ? texts.closed : texts.refused, isFinal: true });
  }

  const answered = items.filter(({ itemRef }) => answerOf(itemRef)).length;
  return (
    <form ref={root} className="rv-body" onSubmit={send} noValidate>
      <noscript>
        <p className="rv-error">{copy.noScript}</p>
      </noscript>
      <div ref={noticeBox} tabIndex={-1} role="status" className="rv-notices">
        {notices.map((notice) => (
          <p key={notice} className="rv-notice-line">
            {notice}
          </p>
        ))}
      </div>
      <div className="rv-progress">
        <p>{fill(copy.progress, { answered, count: items.length })}</p>
        {open.length > 0 ? (
          <a className="rv-link" href="#answer">
            {copy.toSend}
          </a>
        ) : null}
      </div>

      {items.map((item, index) => (
        <article key={item.itemRef} className="rv-item" aria-labelledby={`item-${index}`}>
          <div className="rv-item-text">
            <p className="rv-hint">
              {item.date} · {item.place}
            </p>
            <h2 id={`item-${index}`}>{item.title}</h2>
            {item.caption ? <Quote title={copy.caption}>{item.caption}</Quote> : null}
            {item.assetUrl ? (
              <a className="rv-link" href={item.assetUrl} target="_blank" rel="noopener noreferrer">
                {copy.openAsset}
              </a>
            ) : null}
          </div>
          <Answer
            title={item.title}
            itemRef={item.itemRef}
            answer={answerOf(item.itemRef)}
            isClosed={closed.includes(item.itemRef)}
            draft={draftOf(item.itemRef)}
            error={errors[item.itemRef]}
            isDisabled={!canRun}
            copy={copy}
            form={formCopy}
            onChange={(next) => change(item.itemRef, next)}
          />
        </article>
      ))}

      <section id="answer" className="rv-answer" aria-labelledby="answer-heading">
        {open.length === 0 ? (
          <>
            <h2 id="answer-heading">{copy.done.heading}</h2>
            <p>{copy.done.body}</p>
          </>
        ) : (
          <div className="rv-send">
            <h2 id="answer-heading">{copy.sendHeading}</h2>
            {isInDoubt ? <p className="rv-notice-line">{formCopy.inDoubt.note}</p> : null}
            {chosen.length < open.length ? (
              <button
                type="button"
                className="btn rv-back"
                disabled={!canRun}
                onClick={() => {
                  for (const { itemRef } of open) if (!draftOf(itemRef).decision) change(itemRef, { decision: 'setuju' });
                }}
              >
                {copy.approveRest}
              </button>
            ) : null}
            <div className="rv-field">
              <label htmlFor="answer-name">{formCopy.name}</label>
              <input
                id="answer-name"
                type="text"
                autoComplete="name"
                required
                disabled={!canRun}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'name-hint name-error' : 'name-hint'}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setErrors((current) => without(current, 'name'));
                }}
              />
              <p id="name-hint" className="rv-hint">
                {formCopy.nameHint}
              </p>
              {errors.name ? (
                <p id="name-error" className="rv-error">
                  {errors.name}
                </p>
              ) : null}
            </div>
            <p role="status">
              <strong>
                {fill(copy.summary, {
                  approved: countOf('setuju'),
                  changes: countOf('revisi'),
                  open: open.length - chosen.length,
                })}
              </strong>
            </p>
            <p className="rv-hint">{copy.meaning}</p>
            <div role="alert">
              {errors.nothing || failure ? <p className="rv-error">{errors.nothing ?? failure?.text}</p> : null}
            </div>
            {failure?.isFinal ? (
              <a className="btn btn--lime btn--lg" href="#contact">
                {formCopy.contactLink}
              </a>
            ) : (
              // Not disabled while it sends, because that would take the focus away.
              <button type="submit" className="btn btn--lime btn--lg" disabled={!canRun} aria-disabled={isSending}>
                {isSending ? formCopy.sending : copy.send}
              </button>
            )}
          </div>
        )}
      </section>
    </form>
  );
}

function Answer({
  title,
  itemRef,
  answer,
  isClosed,
  draft: { decision, note },
  error,
  isDisabled,
  copy,
  form,
  onChange,
}: {
  title: string;
  itemRef: string;
  answer: RecordedAnswer | undefined;
  isClosed: boolean;
  draft: Draft;
  error: string | undefined;
  isDisabled: boolean;
  copy: ContentCopy;
  form: FormCopy;
  onChange: (change: Partial<Draft>) => void;
}) {
  const id = `note-${itemRef}`;
  const isRevision = decision === 'revisi';
  if (answer || isClosed) {
    // What was typed and is not on record stays to read, so it can be sent another way.
    const unsent = note.trim() && note.trim() !== answer?.note ? note.trim() : null;
    return (
      <div className="rv-item-answer">
        {answer ? (
          <>
            <p>
              {copy.recorded[answer.decision === 'setuju' ? 'setuju' : 'revisi']} <strong>{answer.name}</strong>, {answer.when}.
            </p>
            {answer.note ? <Quote title={form.resultNote}>{answer.note}</Quote> : null}
          </>
        ) : (
          <p className="rv-notice-line">{copy.itemClosed}</p>
        )}
        {unsent ? <Quote title={form.unsent}>{unsent}</Quote> : null}
      </div>
    );
  }
  return (
    <fieldset className="rv-item-answer" disabled={isDisabled}>
      <legend>
        {copy.legend}
        <span className="rv-sr">: {title}</span>
      </legend>
      <div className="rv-choices">
        {DECISIONS.map((option) => (
          <label key={option} className="rv-choice">
            <input
              type="radio"
              name={`decision-${itemRef}`}
              value={option}
              checked={decision === option}
              onChange={() => onChange({ decision: option })}
            />
            <strong>{copy.choices[option]}</strong>
          </label>
        ))}
      </div>
      <div className={isRevision ? 'rv-step' : 'rv-step is-closed'} inert={!isRevision}>
        <div className="rv-field">
          <label htmlFor={id}>{copy.note}</label>
          <textarea
            id={id}
            rows={3}
            required={isRevision}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-error` : undefined}
            value={note}
            onChange={(event) => onChange({ note: event.target.value })}
          />
          {error ? (
            <p id={`${id}-error`} className="rv-error">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </fieldset>
  );
}
