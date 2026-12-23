import { describe, expect, it } from 'vitest';
import { buildProposalDraft, UNIT_SLUGS, type ClientLocale, type UnitSlug } from '@colonyhub/content/business';
import { changeUnits, describeUnitChange, type Published } from '../units-change';

/** As the scope route gives it. */
const published = (units: UnitSlug[], locale: ClientLocale = 'id'): Published => {
  const { scope, exclusions } = buildProposalDraft({ title: '', model: 'seed', units, locale });
  return { scope: scope.map(({ unit, text }) => ({ unit, text })), exclusions: exclusions.map(({ text }) => text) };
};
const contentOf = (units: UnitSlug[], locale: ClientLocale = 'id') => {
  const { scope, exclusions } = buildProposalDraft({ title: '', model: 'seed', units, locale });
  return { scope, exclusions };
};
type Content = ReturnType<typeof contentOf>;
const change = (content: Content, from: UnitSlug[], to: UnitSlug[], locales: [ClientLocale, ClientLocale] = ['id', 'id']) => {
  let count = 0;
  return changeUnits(content, {
    units: to,
    before: published(from, locales[0]),
    translated: published(from, locales[1]),
    after: published(to, locales[1]),
    newId: () => `baru-${(count += 1)}`,
  });
};
const texts = (rows: { text: string }[]) => rows.map(({ text }) => text);

describe('changing the units of a draft', () => {
  it('gives what a new draft has when nothing was edited', () => {
    for (const [from, to] of [
      [['creative'], ['creative', 'web-development']],
      [['creative', 'web-development'], ['creative']],
      [['strategy', 'creative', 'web-development'], ['growth', 'social', 'data-analytics']],
      [[], [...UNIT_SLUGS]],
    ] as [UnitSlug[], UnitSlug[]][]) {
      const result = change(contentOf(from), from, to);
      expect(texts(result.scope)).toEqual(texts(contentOf(to).scope));
      expect(texts(result.exclusions).sort()).toEqual(texts(contentOf(to).exclusions).sort());
      expect(result.kept).toEqual([]);
    }
  });

  it('keeps what was edited, added or removed by hand', () => {
    const content = contentOf(['creative', 'web-development']);
    const [first, second, ...others] = content.scope;
    const edited = { ...first!, text: 'Isian saya' };
    const added = { id: 'x', unit: 'web-development' as const, text: 'Tambahan saya' };
    const current = { ...content, scope: [edited, ...others, added] };

    const wider = change(current, ['creative', 'web-development'], ['creative', 'web-development', 'social']);
    expect(wider.scope.filter(({ unit }) => unit !== 'social')).toEqual(current.scope);
    expect(texts(wider.scope)).not.toContain(second!.text);
    expect(texts(wider.scope)).toEqual(expect.arrayContaining(texts(contentOf(['social']).scope)));

    const narrower = change(current, ['creative', 'web-development'], ['web-development']);
    expect(narrower.kept).toEqual([edited]);
    expect(narrower.scope).toEqual(current.scope.filter((row) => row === edited || row.unit === 'web-development'));
  });

  it('drops an exclusion that a chosen unit takes care of, and names one that was typed', () => {
    const content = contentOf(['creative']);
    const typed = { id: 't', text: 'Toko online (ditangani Build Unit)' };
    const own = { id: 'o', text: 'Foto udara' };
    const result = change({ ...content, exclusions: [...content.exclusions, typed, own] }, ['creative'], ['creative', 'web-development']);
    expect(result.dropped).toEqual([typed.text]);
    expect(result.exclusions).toContainEqual(own);
    expect(texts(result.exclusions).join()).not.toContain('ditangani Build Unit');
    // Without that unit again, the published ones are back.
    const back = change(result, ['creative', 'web-development'], ['creative']);
    expect(texts(back.exclusions).sort()).toEqual([...texts(content.exclusions), own.text].sort());
  });

  it('never adds a text that is there already', () => {
    const [row] = contentOf(['social']).scope;
    const current = { scope: [{ ...row!, id: 'sendiri' }], exclusions: [] };
    const result = change(current, [], ['social']);
    expect(texts(result.scope).filter((text) => text === row!.text)).toHaveLength(1);
    expect(result.scope).toContainEqual({ ...row!, id: 'sendiri' });
  });

  it('changes nothing when the units stay the same', () => {
    const content = contentOf(['creative']);
    const result = change(content, ['creative'], ['creative']);
    expect(result).toMatchObject(content);
    expect(describeUnitChange(result, { hasNewLanguage: false })).toEqual([]);
  });
});

describe('changing the language', () => {
  it('translates what the site publishes, for every choice of units, and keeps the ids', () => {
    for (let choice = 1; choice < 64; choice++) {
      const units = UNIT_SLUGS.filter((_, index) => choice & (1 << index));
      const content = contentOf(units);
      const result = change(content, units, units, ['id', 'en']);
      const english = contentOf(units, 'en');
      expect(texts(result.scope)).toEqual(texts(english.scope));
      expect(texts(result.exclusions)).toEqual(texts(english.exclusions));
      expect(result.scope.map(({ id }) => id)).toEqual(content.scope.map(({ id }) => id));
    }
  });

  it('leaves what was typed as it is, also together with other units', () => {
    const content = contentOf(['creative']);
    const own = { id: 'x', unit: 'creative' as const, text: 'Isian saya' };
    const result = change({ ...content, scope: [...content.scope, own] }, ['creative'], ['creative', 'social'], ['id', 'en']);
    expect(result.scope).toContainEqual(own);
    expect(texts(result.scope).filter((text) => text !== own.text)).toEqual(texts(contentOf(['creative', 'social'], 'en').scope));
  });
});

it('says in words what has changed', () => {
  const base = { scope: [], exclusions: [], added: 0, removed: 0, exclusionsAdded: 0, exclusionsRemoved: 0, kept: [], dropped: [] };
  expect(
    describeUnitChange(
      {
        ...base,
        added: 5,
        removed: 4,
        exclusionsAdded: 1,
        exclusionsRemoved: 2,
        kept: [{ id: 'a', unit: 'creative', text: 'Isian saya' }],
        dropped: ['Toko online (ditangani Build Unit)'],
      },
      { hasNewLanguage: true },
    ),
  ).toEqual([
    'Cakupan: 5 baris ditambahkan, 4 baris bawaan dihapus.',
    'Tidak termasuk: 1 baris ditambahkan, 2 baris bawaan dihapus.',
    '1 baris cakupan yang Anda tulis tetap ada, walaupun unitnya tidak dipilih lagi. Pindahkan ke unit lain atau hapus.',
    'Dihapus karena sekarang ditangani unit yang dipilih: “Toko online (ditangani Build Unit)”.',
    'Teks bawaan mengikuti bahasa baru. Judul, ringkasan, harga, dan baris yang Anda tulis tetap seperti semula, jadi periksa bahasanya.',
  ]);
});
