import { describe, expect, it } from 'vitest';
import {
  MODEL_UNITS,
  ON_APPROVAL,
  PROPOSAL_MESSAGES,
  UNIT_SLUGS,
  monthlyDuration,
  proposalDraftSchema,
  proposalTotals,
  publishedScope,
  randomUuid,
  readStoredDraft,
  scopeGroups,
  validateProposalForSend,
  unitHandling,
  unitsOfDraft,
  withoutHandledExclusions,
  type ProposalDraft,
  type UnitSlug,
} from '../business';
import { SERVICE_DETAILS } from '../service-details';
import { COLONY_UNITS } from '../services';

const TODAY = '2027-01-08';
const UNTIL = '2027-01-31';
const M1 = '11111111-1111-4111-8111-111111111111';
const M2 = '22222222-2222-4222-8222-222222222222';
const H1 = '33333333-3333-4333-8333-333333333333';
const detailsOf = (unit: string) => SERVICE_DETAILS.find(({ slug }) => slug === unit)!;

type Line = ProposalDraft['lines'][number];
type Installment = ProposalDraft['installments'][number];
const line = (amount: number, more: Partial<Line> = {}): Line => ({
  id: randomUuid(),
  unit: 'creative',
  kind: 'jasa',
  billing: 'sekali',
  description: 'Identitas brand',
  amount,
  ...more,
});
const installment = (amount: number, more: Partial<Installment> = {}): Installment => ({
  id: randomUuid(),
  label: 'Installment',
  amount,
  milestoneId: null,
  dueOn: null,
  ...more,
});
const monthly = { startsOn: null, months: 6, issueDay: 1 };

/** A Seed proposal that can be sent: 10,000,000 in two installments. */
const ready = (overrides: Partial<ProposalDraft> = {}): ProposalDraft => ({
  title: 'Website PT Contoh Satu',
  model: 'seed',
  locale: 'id',
  units: ['creative', 'web-development'],
  summary: '',
  headings: [{ id: H1, title: 'Desain', unit: 'creative' }],
  scope: [{ id: randomUuid(), headingId: H1, text: 'Logo' }],
  exclusions: [{ id: randomUuid(), text: 'Foto produk' }],
  monthly: null,
  assumptions: '',
  lines: [line(6_000_000), line(4_000_000, { unit: 'web-development', description: 'Website' })],
  milestones: [
    { id: M1, title: 'Desain disetujui', dueOn: null },
    { id: M2, title: 'Website tayang', dueOn: '2027-03-01' },
  ],
  installments: [installment(5_000_000, { label: 'Down payment' }), installment(5_000_000, { milestoneId: M2 })],
  ...overrides,
});
const problems = (overrides: Partial<ProposalDraft> = {}, validUntil: string | null = UNTIL) =>
  validateProposalForSend(ready(overrides), validUntil, TODAY).map(({ code, path }) => `${code} ${path}`);

/** The fields the schema complains about; empty when it accepts the draft. */
function refused(value: unknown): string[] {
  const result = proposalDraftSchema.safeParse(value);
  if (result.success) return [];
  return result.error.issues.flatMap((issue) =>
    issue.code === 'unrecognized_keys' ? issue.keys.map((key) => [...issue.path, key].join('.')) : [issue.path.join('.')],
  );
}

describe('publishedScope', () => {
  it('has a heading with the published deliverables of every unit, word for word and in the order of the site', () => {
    for (const locale of ['id', 'en'] as const) {
      expect(publishedScope([...UNIT_SLUGS].reverse(), locale).headings).toEqual(
        UNIT_SLUGS.map((unit) => ({
          title: COLONY_UNITS.find(({ slug }) => slug === unit)!.officialName,
          unit,
          rows: detailsOf(unit).deliverables[locale],
        })),
      );
    }
    expect(publishedScope(['social', 'creative', 'social'], 'en').headings.map(({ unit }) => unit)).toEqual(['creative', 'social']);
    expect(publishedScope([], 'id')).toEqual({ headings: [], exclusions: [] });
  });

  it('names the published exclusions once, except work that an included unit does', () => {
    for (const locale of ['id', 'en'] as const) {
      const textsOf = (units: UnitSlug[]) => publishedScope(units, locale).exclusions;
      const published = (units: readonly UnitSlug[]) => units.flatMap((unit) => detailsOf(unit).exclusions[locale]);
      const handled = (texts: string[]) => texts.map(unitHandling).filter(Boolean);

      expect(handled(textsOf(['strategy'])), locale).toEqual(['creative', 'web-development']);
      expect(textsOf(['creative'])).toEqual(published(['creative']));
      expect(handled(textsOf(['creative']))).toEqual(['web-development', 'growth', 'social']);
      // Seed: the logo and the CMS are part of it; ads and moderation are not.
      expect(new Set(handled(textsOf([...MODEL_UNITS.seed])))).toEqual(new Set(['growth', 'social']));
      expect(handled(textsOf([...UNIT_SLUGS]))).toEqual([]);

      for (const units of [MODEL_UNITS.seed, MODEL_UNITS.grow, MODEL_UNITS.scale]) {
        const texts = textsOf([...units]);
        expect(texts).toHaveLength(new Set(texts).size);
        // Nothing else is dropped.
        const rest = published(units).filter((text) => !texts.includes(text));
        expect(rest.every((text) => units.includes(unitHandling(text)!))).toBe(true);
      }
    }
  });

  it('knows every unit that the published exclusions name', () => {
    for (const locale of ['id', 'en'] as const) {
      const named = SERVICE_DETAILS.flatMap(({ exclusions }) => exclusions[locale]).filter((text) =>
        /\bunit\b|ditangani|handled by/i.test(text),
      );
      // A new wording or a new name must be added to the code, or the contradiction comes back unseen.
      for (const text of named) expect(unitHandling(text), text).not.toBeNull();
      expect(named).toHaveLength(6);
    }
    for (const slug of UNIT_SLUGS) {
      const { officialName } = COLONY_UNITS.find((unit) => unit.slug === slug)!;
      expect(unitHandling(`Pekerjaan lain (ditangani ${officialName})`)).toBe(slug);
      expect(unitHandling(`Other work (handled by ${officialName})`)).toBe(slug);
    }
    for (const text of ['Foto (ditangani Video Unit)', 'Social Unit', 'Anggaran iklan', '']) {
      expect(unitHandling(text), text).toBeNull();
    }
  });

  it('gives exclusions that can be filtered again when units are added', () => {
    const exclusions = publishedScope(['creative'], 'id').exclusions.map((text) => ({ id: randomUuid(), text }));
    const own = { id: randomUuid(), text: 'Foto produk' };
    const kept = withoutHandledExclusions([...exclusions, own], ['creative', 'web-development', 'growth']);
    expect(kept).toEqual([exclusions.find(({ text }) => unitHandling(text) === 'social'), own]);
    expect(exclusions).toHaveLength(3);
  });

  it('leaves the site as it is when the result is edited', () => {
    const before = JSON.stringify(SERVICE_DETAILS);
    publishedScope(['strategy'], 'id').headings[0]!.rows.length = 0;
    expect(JSON.stringify(SERVICE_DETAILS)).toBe(before);
  });
});

describe('the headings of a scope', () => {
  const heading = (title: string, unit: UnitSlug | null = null) => ({ id: randomUuid(), title, unit });
  const row = (headingId: string, text: string) => ({ id: randomUuid(), headingId, text });

  it('are free, and need no unit', () => {
    const own = heading('Pendampingan acara');
    const draft = ready({ headings: [own], scope: [row(own.id, 'Dokumentasi')], lines: [line(10_000_000, { unit: null })] });
    expect(proposalDraftSchema.parse({ ...draft, units: ['growth'] })).toEqual({ ...draft, units: [] });
    expect(problems(draft)).toEqual([]);
  });

  it('give the units of the proposal together with the prices', () => {
    const headings = [heading('A', 'social'), heading('B')];
    expect(unitsOfDraft({ headings, lines: [line(1, { unit: 'strategy' }), line(1, { unit: 'social' })] })).toEqual(['strategy', 'social']);
  });

  it('keep their order and that of their rows', () => {
    const [a, b] = [heading('A'), heading('B')];
    const scope = [row(b.id, '1'), row(a.id, '2'), row(b.id, '3')];
    expect(scopeGroups({ headings: [a, b], scope }).map(({ title, rows }) => [title, rows.map(({ text }) => text)])).toEqual([
      ['A', ['2']],
      ['B', ['1', '3']],
    ]);
  });

  it('must exist for every row, and have a title and a row before sending', () => {
    const [named, unnamed] = [heading('A'), heading(' ')];
    expect(refused(ready({ headings: [named], scope: [row(randomUuid(), 'x')] }))).toEqual(['scope.0.headingId']);
    expect(problems({ headings: [named, unnamed], scope: [row(unnamed.id, 'x')] })).toEqual([
      'heading_empty headings.0.title',
      'text_required headings.1.title',
    ]);
  });

  it('are the names of the units in a proposal from before there were headings', () => {
    const { headings, scope, ...rest } = ready();
    const [one, two, three] = [randomUuid(), randomUuid(), randomUuid()];
    const old = {
      ...rest,
      units: ['creative' as const, 'growth' as const],
      scope: [
        { id: one, unit: 'growth' as const, text: 'Iklan' },
        { id: two, unit: 'creative' as const, text: 'Logo' },
        { id: three, unit: 'growth' as const, text: 'Laporan' },
      ],
    };
    const read = readStoredDraft(old);
    expect(scopeGroups(read).map(({ title, unit, rows }) => [title, unit, rows.map(({ id }) => id)])).toEqual([
      ['Creative Unit', 'creative', [two]],
      ['Growth Unit', 'growth', [one, three]],
    ]);
    expect(read).toMatchObject(rest.lines.length ? { lines: rest.lines, units: ['creative', 'growth'] } : {});
    // It can be saved again as it is, and reading it twice changes nothing.
    expect(refused(read)).toEqual([]);
    expect(readStoredDraft(read)).toEqual(read);
    // What was emptied stays empty.
    expect(readStoredDraft({} as never)).toEqual({});
    expect(headings).not.toEqual([]);
    expect(scope).not.toEqual([]);
  });
});

describe('proposalTotals', () => {
  it('adds up once and monthly, and passthrough as a part of both', () => {
    const lines = [
      line(6_000_000),
      line(4_000_000),
      line(5_000_000, { billing: 'bulanan' }),
      line(3_000_000, { billing: 'bulanan', kind: 'titipan', unit: null }),
    ];
    expect(proposalTotals(ready({ lines }))).toEqual({ once: 10_000_000, monthly: 8_000_000, passthrough: 3_000_000 });
    const ads = line(1, { kind: 'titipan', unit: null });
    expect(proposalTotals(ready({ lines: [...lines, ads] }))).toEqual({
      once: 10_000_001,
      monthly: 8_000_000,
      passthrough: 3_000_001,
    });
    expect(proposalTotals(ready({ lines: [] }))).toEqual({ once: 0, monthly: 0, passthrough: 0 });
  });

  it('is exact for the largest draft that can be saved', () => {
    const lines = Array.from({ length: 100 }, () => line(999_999_999_999));
    expect(refused(ready({ lines, installments: [] }))).toEqual([]);
    expect(proposalTotals(ready({ lines })).once).toBe(99_999_999_999_900);
    expect(refused(ready({ lines: [...lines, line(1)] }))).toEqual(['lines']);
  });

  it('throws instead of giving a total that is not exact', () => {
    for (const amounts of [[0.1, 0.2], [Number.NaN], [-1], [Number.MAX_SAFE_INTEGER, 1]]) {
      expect(() => proposalTotals(ready({ lines: amounts.map((amount) => line(amount)) }))).toThrow(RangeError);
    }
  });
});

describe('proposalDraftSchema', () => {
  it('takes a draft that is only half filled in', () => {
    const draft = ready({
      units: [],
      headings: [{ id: H1, title: '', unit: null }],
      scope: [{ id: randomUuid(), headingId: H1, text: '' }],
      exclusions: [{ id: randomUuid(), text: '' }],
      lines: [line(0, { description: '', unit: null })],
      milestones: [{ id: M1, title: '', dueOn: null }],
      installments: [installment(0, { label: '' }), installment(5, { milestoneId: M1, dueOn: '2027-01-01' })],
      monthly: { startsOn: null, months: null, issueDay: 31 },
    });
    expect(proposalDraftSchema.parse(draft)).toEqual(draft);
    expect(problems(draft)).not.toEqual([]);
  });

  it('refuses unknown and missing fields at every level', () => {
    const draft = ready({ monthly });
    expect(refused({ ...draft, total: 1 })).toEqual(['total']);
    expect(refused({ ...draft, monthly: { ...monthly, price: 1 } })).toEqual(['monthly.price']);
    for (const list of ['headings', 'scope', 'exclusions', 'lines', 'milestones', 'installments'] as const) {
      const [first, ...others] = draft[list];
      expect(refused({ ...draft, [list]: [{ ...first, note: 'x' }, ...others] })).toEqual([`${list}.0.note`]);
    }
    for (const field of Object.keys(draft)) {
      expect(refused({ ...draft, [field]: undefined }), field).toEqual([field]);
    }
  });

  it('refuses the same id twice, also in two lists', () => {
    const twice = line(1);
    expect(refused(ready({ lines: [twice, { ...twice }] }))).toEqual(['lines.1.id']);
    expect(refused(ready({ installments: [installment(1, { id: M1 })] }))).toEqual(['installments.0.id']);
    // Ids are uuids, and those are the same in capitals.
    const id = 'abcdefab-1111-4111-8111-111111111111';
    expect(refused(ready({ lines: [line(1, { id }), line(1, { id: id.toUpperCase() })] }))).toEqual(['lines.1.id']);
    expect(refused(ready({ lines: [line(1, { id: 'baris-1' })] }))).toEqual(['lines.0.id']);
  });

  it('refuses an installment that points to a milestone that is gone', () => {
    expect(refused(ready({ milestones: [] }))).toEqual(['installments.1.milestoneId']);
    const milestones = [{ id: M1.toUpperCase(), title: 'A', dueOn: null }];
    const parsed = proposalDraftSchema.parse(ready({ milestones, installments: [installment(1, { milestoneId: M1 })] }));
    expect(parsed.milestones[0]!.id).toBe(M1);
  });

  it('refuses values nobody could mean', () => {
    for (const amount of [-1, 0.5, 1_000_000_000_001, Number.NaN, '5', null]) {
      expect(refused(ready({ lines: [line(amount as number)] })), String(amount)).toEqual(['lines.0.amount']);
      expect(refused(ready({ installments: [installment(amount as number)] }))).toEqual(['installments.0.amount']);
    }
    expect(refused(ready({ title: ' ' }))).toEqual(['title']);
    expect(refused(ready({ units: ['social', 'social'] }))).toEqual(['units']);
    expect(refused({ ...ready(), model: 'besar' })).toEqual(['model']);
    expect(refused({ ...ready(), locale: 'fr' })).toEqual(['locale']);
    expect(refused(ready({ milestones: [{ id: M2, title: 'A', dueOn: '2027-02-30' }] }))).toEqual(['milestones.0.dueOn']);
    for (const issueDay of [0, 32, 1.5]) {
      expect(refused(ready({ monthly: { ...monthly, issueDay } }))).toEqual(['monthly.issueDay']);
    }
    for (const months of [0, 121, 1.5]) expect(refused(ready({ monthly: { ...monthly, months } }))).toEqual(['monthly.months']);
    // Postgres cannot store these inside jsonb.
    for (const text of ['a\0b', 'a\ud800b']) expect(refused(ready({ summary: text }))).toEqual(['summary']);
    expect(refused(ready({ summary: "Line satu\nLine dua 🐜" }))).toEqual([]);
  });
});

describe('validateProposalForSend', () => {
  it('finds nothing wrong with a complete proposal', () => {
    expect(refused(ready())).toEqual([]);
    expect(problems()).toEqual([]);
    expect(problems({}, TODAY)).toEqual([]);
  });

  it('needs scope and a price', () => {
    expect(problems({ headings: [], scope: [] })).toEqual(['scope_empty scope']);
    expect(problems({ lines: [], installments: [] })).toEqual(['lines_empty lines']);
  });

  it('needs no unit, not for a service and not for passthrough', () => {
    expect(problems({ lines: [line(6_000_000, { unit: null }), line(4_000_000, { unit: null, kind: 'titipan' })] })).toEqual([]);
  });

  it('needs installments that add up to the one-time lines exactly', () => {
    expect(problems({ installments: [installment(9_999_999)] })).toEqual(['installments_mismatch installments']);
    expect(problems({ installments: [installment(10_000_001)] })).toEqual(['installments_mismatch installments']);
    expect(problems({ installments: [] })).toEqual(['installments_mismatch installments']);
    // Passthrough that is paid once is part of it, monthly lines are not.
    const lines = [line(9_000_000), line(1_000_000, { unit: null, kind: 'titipan' }), line(7, { billing: 'bulanan' })];
    expect(problems({ lines, monthly, installments: [installment(10_000_000)] })).toEqual([]);
    expect(problems({ lines: [lines[2]!], monthly, installments: [] })).toEqual([]);
    expect(problems({ lines: [lines[2]!], monthly, installments: [installment(1)] })).toEqual([
      'installments_mismatch installments',
    ]);
  });

  it('lets an installment follow a milestone or a date, not both', () => {
    const [half, dated] = [installment(5_000_000), installment(5_000_000, { dueOn: '2027-02-01' })];
    expect(problems({ installments: [half, dated] })).toEqual([]);
    expect(problems({ installments: [half, { ...dated, milestoneId: M1 }] })).toEqual([
      'installment_ambiguous installments.1.dueOn',
    ]);
  });

  it('bills a milestone once', () => {
    const on = (milestoneId: string, amount: number) => installment(amount, { milestoneId });
    expect(problems({ installments: [on(M1, 5_000_000), on(M2, 5_000_000)] })).toEqual([]);
    expect(problems({ installments: [on(M1, 5_000_000), on(M1, 3_000_000), on(M1, 2_000_000)] })).toEqual([
      'milestone_reused installments.1.milestoneId',
      'milestone_reused installments.2.milestoneId',
    ]);
    expect(problems({ milestones: [], installments: [on(M1, 10_000_000)] })).toEqual([
      'milestone_unknown installments.0.milestoneId',
    ]);
  });

  it('needs the monthly terms as soon as there is a monthly line', () => {
    const lines = [line(5_000_000, { billing: 'bulanan' })];
    expect(problems({ lines, installments: [] })).toEqual(['monthly_missing monthly']);
    expect(problems({ lines, installments: [], monthly: { startsOn: null, months: null, issueDay: 1 } })).toEqual([]);
  });

  it('needs a last day that is not in the past', () => {
    expect(problems({}, null)).toEqual(['valid_until_missing validUntil']);
    expect(problems({}, '2027-01-07')).toEqual(['valid_until_past validUntil']);
  });

  it('sends no empty row', () => {
    const empty = {
      scope: [{ id: randomUuid(), headingId: H1, text: ' ' }],
      exclusions: [{ id: randomUuid(), text: '' }],
      lines: [line(10_000_000, { description: '' }), line(0)],
      milestones: [{ id: M1, title: '', dueOn: null }],
      installments: [installment(10_000_000, { label: '' }), installment(0)],
    };
    expect(problems(empty)).toEqual([
      'text_required scope.0.text',
      'text_required exclusions.0.text',
      'text_required lines.0.description',
      'text_required milestones.0.title',
      'text_required installments.0.label',
      'installment_amount_required installments.1.amount',
    ]);
  });

  it('refuses an installment of nothing, which could never be billed', () => {
    expect(problems({ installments: [installment(10_000_000), installment(0)] })).toEqual([
      'installment_amount_required installments.1.amount',
    ]);
    const lines = [line(5, { billing: 'bulanan' }), line(0, { description: 'Consultation awal' })];
    expect(problems({ lines, monthly, installments: [installment(0)] })).toEqual([
      'installment_amount_required installments.0.amount',
    ]);
  });

  it('sends a free line, but not a proposal that is free altogether', () => {
    const free = line(0, { description: 'Consultation awal' });
    expect(problems({ lines: [line(10_000_000), free] })).toEqual([]);
    const lines = [line(5, { billing: 'bulanan' }), free];
    expect(problems({ lines, monthly, installments: [] })).toEqual([]);
    expect(problems({ lines: [free, line(0)], installments: [] })).toEqual(['amount_required lines']);
    expect(problems({ lines: [], installments: [] })).toEqual(['lines_empty lines']);
  });

  it('gives every problem at once, each with a message and a path in the draft', () => {
    const draft = ready({
      headings: [],
      scope: [],
      lines: [line(10_000_000, { unit: null }), line(1, { billing: 'bulanan' })],
      installments: [
        installment(1, { milestoneId: M1, dueOn: '2027-02-01' }),
        installment(1, { milestoneId: M1 }),
      ],
    });
    const found = validateProposalForSend(draft, '2026-12-31', TODAY);
    expect(found.map(({ code }) => code).sort()).toEqual([
      'installment_ambiguous',
      'installments_mismatch',
      'milestone_reused',
      'monthly_missing',
      'scope_empty',
      'valid_until_past',
    ]);
    for (const { code, path } of found) {
      expect(PROPOSAL_MESSAGES[code].length, code).toBeGreaterThan(10);
      let place: unknown = { ...draft, validUntil: '2026-12-31' };
      for (const key of path.split('.')) {
        expect(place, path).toHaveProperty(key);
        place = (place as Record<string, unknown>)[key];
      }
    }
  });
});

describe('what an empty date or duration means', () => {
  it('starts on the day of approval, and goes on until it is stopped', () => {
    expect(ON_APPROVAL).toEqual({ id: 'Saat disetujui', en: 'On approval' });
    expect(monthlyDuration(null, 'id')).toBe('Berjalan sampai dihentikan');
    expect(monthlyDuration(null, 'en')).toBe('Runs until stopped');
  });

  it('counts months in both languages', () => {
    expect([1, 6].map((months) => monthlyDuration(months, 'id'))).toEqual(['1 bulan', '6 bulan']);
    expect([1, 6].map((months) => monthlyDuration(months, 'en'))).toEqual(['1 month', '6 months']);
  });
});
