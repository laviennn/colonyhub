/** What a form holds. Numbers and dates are kept as the text in their field. */
export type FormValue = string | boolean | string[];
export type FormValues = Record<string, FormValue>;

/** `kept` is what the user typed, or null when the field now shows the latest value. */
export type Difference = { name: string; latest: FormValue; kept: FormValue | null };

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * For a record that someone else changed while a form was open. Fields the user changed keep what they
 * typed; all others take the latest value, so saving cannot undo the other person's work unseen.
 */
export function mergeLatest<V extends FormValues>(
  base: V,
  mine: V,
  latest: V,
): { values: V; differences: Difference[] } {
  const differences: Difference[] = [];
  const entries = Object.keys(base).map((name) => {
    const isEdited = !isSame(mine[name], base[name]);
    const kept = isEdited && !isSame(mine[name], latest[name]) ? mine[name]! : null;
    if (kept !== null || (!isEdited && !isSame(latest[name], base[name]))) {
      differences.push({ name, latest: latest[name]!, kept });
    }
    return [name, isEdited ? mine[name] : latest[name]];
  });
  return { values: Object.fromEntries(entries) as V, differences };
}
