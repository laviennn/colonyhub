import { expect, it } from 'vitest';
import { PROPOSAL_MESSAGES } from '@colonyhub/content/business';
import { changeRow, packRows, valuesOf, type EditorValues } from '../draft-form';
import { placeOf, sendProblems } from '../problems';

const scope = [{ unit: 'creative' }, { unit: 'social' }, { unit: 'creative' }] as const;

it('names the place of a problem as the screen does', () => {
  expect(
    ['title', 'scope', 'scope.2.text', 'exclusions.0.text', 'lines', 'lines.1.amount', 'milestones.0.title', 'installments.3.dueOn', 'monthly', 'monthly.months', 'validUntil', 'leadId'].map(
      (path) => placeOf(path, [...scope]),
    ),
  ).toEqual([
    'Judul',
    'Cakupan',
    'Cakupan Creative 2',
    'Tidak termasuk 1',
    'Harga',
    'Harga 2',
    'Milestone 1',
    'Termin 4',
    'Tagihan bulanan',
    'Tagihan bulanan',
    'Berlaku sampai',
    'Prospek',
  ]);
  // A field that a later version of the screen no longer knows is still named somehow.
  expect(placeOf('lain.0', [...scope])).toBe('Isian lain');
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const today = '2026-12-23';
const complete: EditorValues = valuesOf({
  leadId: null,
  validUntil: today,
  draft: {
    title: 'Website',
    model: 'seed',
    locale: 'id',
    units: ['creative'],
    summary: '',
    scope: [{ id: id(1), unit: 'creative', text: 'Desain' }],
    exclusions: [],
    lines: [{ id: id(2), unit: 'creative', kind: 'jasa', billing: 'sekali', description: 'Desain', amount: 1_000_000 }],
    milestones: [],
    installments: [{ id: id(3), label: 'Awal', amount: 1_000_000, milestoneId: null, dueOn: null }],
    monthly: { startsOn: null, months: null, issueDay: 1 },
    assumptions: '',
  },
});
const pathsOf = (overrides: Partial<EditorValues>) => Object.keys(sendProblems({ ...complete, ...overrides }, today));

it('finds nothing to complain about in a complete draft', () => {
  expect(sendProblems(complete, today)).toEqual({});
});

it('gives every problem at once, by the path of its field', () => {
  expect(
    sendProblems({ ...complete, title: ' ', scope: [], lines: packRows([]), validUntil: '' }, today),
  ).toEqual({
    title: PROPOSAL_MESSAGES.text_required,
    scope: PROPOSAL_MESSAGES.scope_empty,
    lines: PROPOSAL_MESSAGES.lines_empty,
    installments: PROPOSAL_MESSAGES.installments_mismatch,
    validUntil: PROPOSAL_MESSAGES.valid_until_missing,
  });
});

it('also names what the server would refuse to save', () => {
  // Without a message that the installments do not add up: nobody can tell while an amount is unclear.
  expect(pathsOf({ lines: changeRow(complete.lines, id(2), { amount: '1,5 juta' }) })).toEqual(['lines.0.amount']);
  expect(pathsOf({ installments: changeRow(complete.installments, id(3), { amount: 'x' }) })).toEqual([
    'installments.0.amount',
  ]);
  expect(pathsOf({ installments: changeRow(complete.installments, id(3), { when: 'tanggal' }) })).toEqual([
    'installments.0.dueOn',
  ]);
  expect(pathsOf({ 'monthly.months': '0', 'monthly.issueDay': '32' })).toEqual(['monthly.months', 'monthly.issueDay']);
  expect(pathsOf({ 'monthly.months': '0', 'monthly.issueDay': '', monthly: false })).toEqual([]);
});
