import { expect, it } from 'vitest';
import { proposalInputSchema, type ProposalDraft } from '@colonyhub/content/business';
import { changeRow, moneyOf, moveRow, packRows, readDraft, removeHeading, removeMilestone, rowsOf, toInput, valuesOf, type EditorValues } from '../draft-form';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const clientId = id(900);
const draft: ProposalDraft = {
  title: 'Website perusahaan',
  model: 'seed',
  locale: 'id',
  units: ['creative'],
  summary: "Line satu\nLine dua",
  headings: [
    { id: id(20), title: 'Desain', unit: 'creative' },
    { id: id(21), title: 'Lainnya', unit: null },
  ],
  scope: [
    { id: id(1), headingId: id(20), text: 'Desain' },
    { id: id(22), headingId: id(21), text: 'Rapat' },
    { id: id(23), headingId: id(20), text: 'Logo' },
  ],
  exclusions: [{ id: id(2), text: 'Foto produk' }],
  lines: [
    { id: id(3), unit: 'creative', kind: 'jasa', billing: 'sekali', description: 'Desain', amount: 10_000_000 },
    { id: id(4), unit: null, kind: 'titipan', billing: 'sekali', description: 'Licence', amount: 500_000 },
    { id: id(5), unit: null, kind: 'titipan', billing: 'bulanan', description: 'Ads', amount: 3_000_000 },
    { id: id(6), unit: 'creative', kind: 'jasa', billing: 'sekali', description: 'Consultation', amount: 0 },
  ],
  milestones: [{ id: id(7), title: 'Published', dueOn: '2027-03-01' }],
  installments: [
    { id: id(8), label: 'Awal', amount: 5_000_000, milestoneId: null, dueOn: null },
    { id: id(9), label: 'Published', amount: 3_000_000, milestoneId: id(7), dueOn: null },
    { id: id(10), label: 'Akhir', amount: 1_000_000, milestoneId: null, dueOn: '2027-04-01' },
  ],
  monthly: { startsOn: null, months: 6, issueDay: 5 },
  assumptions: 'Client menyiapkan teks.',
};
const values = (overrides: Partial<EditorValues> = {}): EditorValues => ({
  ...valuesOf({ draft, leadId: null, validUntil: '2027-01-31' }),
  ...overrides,
});
const setAmount = (row: number, amount: string) => ({ lines: changeRow(values().lines, id(row), { amount }) });

it('gives back exactly what it was filled with', () => {
  const input = { clientId, leadId: id(901), draft, validUntil: '2027-01-31' };
  const filled = valuesOf(input);
  expect(toInput(filled, clientId)).toEqual(input);
  expect(proposalInputSchema.safeParse(toInput(filled, clientId)).success).toBe(true);
  const empty = { ...input, leadId: null, validUntil: null, draft: { ...draft, monthly: null } };
  expect(toInput(valuesOf(empty), clientId)).toEqual(empty);
});

it('does not depend on the order in which the database gives the keys', () => {
  const reordered = JSON.parse(JSON.stringify(draft.lines).replace(/"id":"([^"]+)",(.*?)}/g, '$2,"id":"$1"}').replaceAll('{"', '{"'));
  expect(Object.keys(reordered[0])[0]).not.toBe('id');
  expect(valuesOf({ draft: { ...draft, lines: reordered }, leadId: null, validUntil: '2027-01-31' })).toEqual(values());
});

it('stores an amount that was left empty as 0, and lets the server refuse one it cannot read', () => {
  const amountOf = (text: string) => toInput(values(setAmount(3, text)), clientId).draft.lines[0]!.amount;
  expect([amountOf(''), amountOf('0'), amountOf('1.250.000'), amountOf('Rp 750000')]).toEqual([0, 0, 1_250_000, 750_000]);
  expect(amountOf('1,5 juta')).toBe('1,5 juta');
  const months = toInput(values({ 'monthly.months': 'enam' }), clientId).draft.monthly;
  expect(months).toMatchObject({ months: 'enam' });
});

it('refuses a chosen date that is missing instead of billing on approval', () => {
  const installments = changeRow(values().installments, id(10), { dueOn: '' });
  const input = toInput(values({ installments }), clientId);
  expect(input.draft.installments[2]).toMatchObject({ dueOn: '', milestoneId: null });
  expect(proposalInputSchema.safeParse(input).error!.issues[0]!.path).toEqual(['draft', 'installments', 2, 'dueOn']);
});

it('adds up exactly while someone types', () => {
  expect(moneyOf(values())).toEqual({
    once: { total: 10_500_000, passthrough: 500_000 },
    monthly: { total: 3_000_000, passthrough: 3_000_000 },
    installments: 9_000_000,
    left: 1_500_000,
    unreadable: 0,
  });
  expect(moneyOf(values(setAmount(3, '8.500.000')))).toMatchObject({ once: { total: 9_000_000 }, left: 0 });
  expect(moneyOf(values(setAmount(3, '1.000.000')))).toMatchObject({ left: -7_500_000 });
  // Not one clear amount, or more than the server takes: left out, and said.
  for (const text of ['1.5', 'sepuluh', '9007199254740991']) {
    expect(moneyOf(values(setAmount(3, text)))).toMatchObject({ once: { total: 500_000 }, unreadable: 1 });
  }
  expect(moneyOf(values({ lines: [] }))).toMatchObject({ once: { total: 0, passthrough: 0 }, left: -9_000_000 });
});

it('reads a draft at any moment for the checks before sending', () => {
  expect(readDraft(values())).toEqual(draft);
  expect(readDraft(values(setAmount(3, 'x'))).lines[0]!.amount).toBe(0);
});

it('bills an installment on approval when its milestone is removed, and says which', () => {
  const result = removeMilestone(values(), id(7));
  expect(rowsOf('milestones', result.milestones)).toEqual([]);
  expect(result.released).toEqual(['Published']);
  expect(proposalInputSchema.safeParse(toInput({ ...values(), ...result }, clientId)).success).toBe(true);
  expect(rowsOf('installments', result.installments)[1]).toMatchObject({ when: '', amount: '3.000.000' });
});

it('changes one row and no other', () => {
  const texts = packRows([{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }]);
  expect(changeRow(texts, 'b', { text: 'z' })).toEqual(packRows([{ id: 'a', text: 'x' }, { id: 'b', text: 'z' }]));
});

it('moves a heading past the next one, and a row past the next one under the same heading', () => {
  const idsOf = (texts: string[]) => texts.map((text) => JSON.parse(text).id);
  const { headings, scope } = values();
  expect(idsOf(moveRow(headings, id(20), 1))).toEqual([id(21), id(20)]);
  expect(idsOf(moveRow(scope, id(1), 1, 'headingId'))).toEqual([id(23), id(22), id(1)]);
  expect(idsOf(moveRow(scope, id(23), -1, 'headingId'))).toEqual([id(23), id(22), id(1)]);
  // At an end, or under another heading only: it stays.
  expect(moveRow(headings, id(20), -1)).toEqual(headings);
  expect(moveRow(scope, id(22), 1, 'headingId')).toEqual(scope);
});

it('takes the rows of a heading along when it is deleted, and no others', () => {
  const left = removeHeading(values(), id(20));
  expect(rowsOf('headings', left.headings).map((row) => row.id)).toEqual([id(21)]);
  expect(rowsOf('scope', left.scope).map((row) => row.id)).toEqual([id(22)]);
  expect(toInput(values(left), clientId).draft.units).toEqual(['creative']);
  expect(toInput(values({ ...left, lines: [] }), clientId).draft.units).toEqual([]);
});
