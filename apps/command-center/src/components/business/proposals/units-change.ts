import { UNIT_SLUGS, withoutHandledExclusions, type UnitSlug } from '@colonyhub/content/business';
import type { RowOf } from './draft-form';

/** What the site publishes for a choice of units, as the scope route gives it. */
export type Published = { scope: { unit: UnitSlug; text: string }[]; exclusions: string[] };

type Content = { scope: RowOf<'scope'>[]; exclusions: RowOf<'exclusions'>[] };

export type UnitChange = Content & {
  added: number;
  removed: number;
  exclusionsAdded: number;
  exclusionsRemoved: number;
  /** Rows a person wrote for a unit that is no longer chosen. They stay. */
  kept: RowOf<'scope'>[];
  /** Typed exclusions that a chosen unit takes care of now. */
  dropped: string[];
};

const scopeKey = ({ unit, text }: { unit: string; text: string }) => `${unit} ${text}`;

/** What is in `next` and not in `previous`. */
const without = (next: string[], previous: string[]) => new Set(next.filter((key) => !previous.includes(key)));

/** The same text in the other language stands at the same place. */
function translator(before: string[], translated: string[]) {
  const isParallel = before.length === translated.length;
  return (key: string) => (isParallel ? translated[before.indexOf(key)] : undefined);
}

/**
 * The content of a draft after its units, its language or both have changed. Only rows that still say
 * exactly what the site publishes are replaced or removed. What a person wrote stays, and what they
 * removed does not come back.
 */
export function changeUnits(
  { scope, exclusions }: Content,
  {
    units,
    before,
    translated,
    after,
    newId,
  }: {
    units: readonly UnitSlug[];
    /** Published for the units and the language from before. */
    before: Published;
    /** For the units from before in the new language. */
    translated: Published;
    after: Published;
    newId: () => string;
  },
): UnitChange {
  const translateScope = translator(
    before.scope.map(scopeKey),
    translated.scope.map(({ text }) => text),
  );
  const translateExclusion = translator(before.exclusions, translated.exclusions);
  const nowScope = scope.map((row) => ({ ...row, text: translateScope(scopeKey(row)) ?? row.text }));
  const nowExclusions = exclusions.map((row) => ({ ...row, text: translateExclusion(row.text) ?? row.text }));

  const goneScope = without(translated.scope.map(scopeKey), after.scope.map(scopeKey));
  const newScope = without(after.scope.map(scopeKey), [...translated.scope, ...nowScope].map(scopeKey));
  const goneExclusions = without(translated.exclusions, after.exclusions);
  const newExclusions = without(after.exclusions, [...translated.exclusions, ...nowExclusions.map(({ text }) => text)]);

  const keptScope = nowScope.filter((row) => !goneScope.has(scopeKey(row)));
  const addedScope = after.scope
    .filter((row) => newScope.has(scopeKey(row)))
    .map(({ unit, text }) => ({ id: newId(), unit, text }));
  const leftExclusions = nowExclusions.filter(({ text }) => !goneExclusions.has(text));
  const keptExclusions = withoutHandledExclusions(leftExclusions, units);

  return {
    scope:
      addedScope.length === 0
        ? keptScope
        : [...keptScope, ...addedScope].sort((a, b) => UNIT_SLUGS.indexOf(a.unit) - UNIT_SLUGS.indexOf(b.unit)),
    exclusions: [...keptExclusions, ...[...newExclusions].map((text) => ({ id: newId(), text }))],
    added: addedScope.length,
    removed: nowScope.length - keptScope.length,
    exclusionsAdded: newExclusions.size,
    exclusionsRemoved: nowExclusions.length - leftExclusions.length,
    kept: keptScope.filter(({ unit }) => !units.includes(unit)),
    dropped: leftExclusions.filter((row) => !keptExclusions.includes(row)).map(({ text }) => text),
  };
}

function countChanges(name: string, added: number, removed: number): string[] {
  const parts = [added > 0 && `${added} baris ditambahkan`, removed > 0 && `${removed} baris bawaan dihapus`].filter(Boolean);
  return parts.length > 0 ? [`${name}: ${parts.join(', ')}.`] : [];
}

/** In sentences, for the person who chose the units. Empty when no row changed. */
export function describeUnitChange(change: UnitChange, { hasNewLanguage }: { hasNewLanguage: boolean }): string[] {
  const { kept, dropped } = change;
  return [
    ...countChanges('Cakupan', change.added, change.removed),
    ...countChanges('Tidak termasuk', change.exclusionsAdded, change.exclusionsRemoved),
    ...(kept.length > 0
      ? [
          `${kept.length} baris cakupan yang Anda tulis tetap ada, walaupun unitnya tidak dipilih lagi. Pindahkan ke unit lain atau hapus.`,
        ]
      : []),
    ...(dropped.length > 0
      ? [`Dihapus karena sekarang ditangani unit yang dipilih: ${dropped.map((text) => `“${text}”`).join(', ')}.`]
      : []),
    ...(hasNewLanguage
      ? [
          'Teks bawaan mengikuti bahasa baru. Judul, ringkasan, harga, dan baris yang Anda tulis tetap seperti semula, jadi periksa bahasanya.',
        ]
      : []),
  ];
}
