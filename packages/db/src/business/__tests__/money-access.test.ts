import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ProjectDetail } from '../projects';
import { milestoneMoneyFields, moneyFieldsIn, moneyView, type MoneyView } from '../money-access';

const at = new Date('2027-01-08T00:00:00Z');
const detail = {
  name: 'Website baru',
  dueOn: null,
  units: ['creative'],
  milestones: { items: [{ id: 'a', amount: 7_654_321, at }, { id: 'b', amount: null, at }], limitReached: false },
  member: { name: 'Rina', defaultRate: 7_654_321, rateUnit: 'jam' as const },
};

describe('moneyView', () => {
  it('leaves the fields with money out completely, at any depth', () => {
    const view = moneyView(detail, false);
    expect(view).toStrictEqual({
      name: 'Website baru',
      dueOn: null,
      units: ['creative'],
      milestones: { items: [{ id: 'a', at }, { id: 'b', at }], limitReached: false },
      member: { name: 'Rina' },
    });
    for (const text of ['amount', 'defaultRate', 'rateUnit', '7654321']) expect(JSON.stringify(view)).not.toContain(text);
    // The stored record is not touched.
    expect(detail.member.defaultRate).toBe(7_654_321);
  });

  it('gives everything to someone who may see it', () => {
    expect(moneyView(detail, true)).toBe(detail);
    expect([moneyView(null, false), moneyView([1], false)]).toEqual([null, [1]]);
  });

  it('makes a screen say what it does without an amount', () => {
    expectTypeOf<MoneyView<{ id: string; amount: number | null }>['amount']>().toEqualTypeOf<number | null | undefined>();
    expectTypeOf<MoneyView<ProjectDetail>['milestones']['items'][number]['amount']>().toEqualTypeOf<number | null | undefined>();
    expectTypeOf<MoneyView<ProjectDetail>['project']['createdAt']>().toEqualTypeOf<Date>();
  });
});

describe('moneyFieldsIn', () => {
  it('finds what may not be written without finance:view, also when it would clear an amount', () => {
    expect(moneyFieldsIn({ title: 'Tayang' })).toEqual([]);
    expect(moneyFieldsIn({ title: 'Tayang', amount: undefined })).toEqual([]);
    expect(moneyFieldsIn({ title: 'Tayang', amount: null })).toEqual(['amount']);
    expect(moneyFieldsIn({ input: { rateUnit: 'jam', defaultRate: 0 } }).sort()).toEqual(['defaultRate', 'rateUnit']);
    expect(moneyFieldsIn([{ amount: 1 }, { amount: 2 }])).toEqual(['amount']);
  });
});

describe('milestoneMoneyFields', () => {
  const finished = { billWhen: 'selesai', dueOn: '2027-01-20' } as const;
  const dated = { billWhen: 'tanggal', dueOn: '2027-01-20' } as const;

  it('counts an amount, how it is billed, and the date only while that decides when', () => {
    expect(milestoneMoneyFields({ amount: null }, finished)).toEqual(['amount']);
    expect(milestoneMoneyFields({ billWhen: 'tanggal' }, finished)).toEqual(['billWhen']);
    expect(milestoneMoneyFields({ billWhen: 'selesai', dueOn: null }, dated)).toEqual(['billWhen', 'dueOn']);
    expect(milestoneMoneyFields({ dueOn: '2027-02-01' }, dated)).toEqual(['dueOn']);
    expect(milestoneMoneyFields({ dueOn: '2027-02-01' }, finished)).toEqual([]);
    expect(milestoneMoneyFields({ ...dated }, dated)).toEqual([]);
  });

  it('takes a new one as billed when it is finished', () => {
    expect(milestoneMoneyFields({ ...finished }, null)).toEqual([]);
    expect(milestoneMoneyFields({ ...dated }, null)).toEqual(['billWhen', 'dueOn']);
  });
});
