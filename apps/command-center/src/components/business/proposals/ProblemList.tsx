'use client';

import { useEffect, useRef } from 'react';
import { type EditorValues, rowsOf } from './draft-form';
import { placeOf, PLACES } from './problems';

/** Goes to the field of a path, or to the heading of its part when there is no such field. */
export function goToField(path: string): void {
  const find = (name: string) => document.querySelector<HTMLElement>(`form [data-field="${CSS.escape(name)}"]`);
  const field = find(path) ?? find(path.split('.')[0]!);
  field?.scrollIntoView({ block: 'center' });
  field?.focus({ preventScroll: true });
}

/** Everything that is missing before sending, each leading to its place. It shrinks while someone types. */
export function ProblemList({
  problems,
  asked,
  refused,
  values,
}: {
  problems: Record<string, string>;
  /** Changes every time someone wants to send, to bring them back to this list. */
  asked: number;
  /** What the server refused. A new answer brings them back here as well. */
  refused: Record<string, string>;
  values: EditorValues;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, [asked, refused]);

  const scope = { headings: rowsOf('headings', values.headings), scope: rowsOf('scope', values.scope) };
  const parts = Object.keys(PLACES);
  const placeInPage = ([path]: [string, string]) => parts.indexOf(path.split('.')[0]!);
  const entries = Object.entries(problems).sort((a, b) => placeInPage(a) - placeInPage(b));
  return (
    <div
      ref={box}
      tabIndex={-1}
      role="group"
      aria-labelledby="proposal-problems"
      className={`cc-alert cc-problems ${entries.length > 0 ? 'cc-alert--error' : 'cc-alert--ok'}`}
    >
      <p id="proposal-problems" aria-live="polite">
        <strong>
          {entries.length > 0
            ? `Cannot be sent yet. Things to complete: ${entries.length}`
            : 'Everything is complete. Choose Send to continue.'}
        </strong>
      </p>
      {entries.length > 0 ? (
        <ul>
          {entries.map(([path, message]) => (
            <li key={path}>
              <button type="button" onClick={() => goToField(path)}>
                <span>{placeOf(path, scope)}</span>: {message}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
