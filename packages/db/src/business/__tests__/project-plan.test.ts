import { describe, expect, it } from 'vitest';
import { proposalDraftSchema, proposalTotals, randomUuid, UNIT_SLUGS, type ProposalDraft } from '@colonyhub/content/business';
import { planProject } from '../project-plan';

const TODAY = '2027-01-08';
const [FREE, DESIGN] = [randomUuid(), randomUuid()];
const row = <T extends object>(values: T) => ({ id: randomUuid(), ...values });
const line = (amount: number, more: Partial<ProposalDraft['lines'][number]> = {}) =>
  row({ unit: 'creative' as const, kind: 'jasa' as const, billing: 'sekali' as const, description: 'Desain', amount, ...more });
const installment = (label: string, amount: number, more: { milestoneId?: string; dueOn?: string } = {}) =>
  row({ label, amount, milestoneId: null, dueOn: null, ...more });
const draft = (overrides: Partial<ProposalDraft> = {}): ProposalDraft => ({
  title: 'Website baru',
  model: 'seed',
  locale: 'id',
  units: ['creative'],
  summary: '',
  headings: [
    { id: FREE, title: 'Pendampingan', unit: null },
    { id: DESIGN, title: 'Desain', unit: 'creative' },
  ],
  scope: [row({ headingId: DESIGN, text: 'Logo' }), row({ headingId: FREE, text: 'Rapat' }), row({ headingId: DESIGN, text: 'Panduan' })],
  exclusions: [],
  lines: [],
  milestones: [],
  installments: [],
  monthly: null,
  assumptions: '',
  ...overrides,
});
const sum = (plan: ReturnType<typeof planProject>) => plan.milestones.reduce((total, { amount }) => total + (amount ?? 0), 0);

describe('planProject', () => {
  it('makes one deliverable of every line of the scope, in the order of the headings, and none of a price', () => {
    const content = draft({
      lines: [line(1_000), line(2_000, { kind: 'titipan', unit: null, description: 'Domain' }), line(0)],
      installments: [installment('Lunas', 3_000)],
    });
    const [logo, meeting, guide] = content.scope;
    expect(planProject(content, TODAY).deliverables).toEqual([
      { unit: null, title: 'Rapat', sort: 0, sourceScopeId: meeting!.id },
      { unit: 'creative', title: 'Logo', sort: 1, sourceScopeId: logo!.id },
      { unit: 'creative', title: 'Panduan', sort: 2, sourceScopeId: guide!.id },
    ]);
  });

  it('puts an amount on its milestone and gives every other installment a milestone of its own', () => {
    const [design, live] = [row({ title: 'Desain', dueOn: '2027-02-01' }), row({ title: 'Tayang', dueOn: null })];
    const content = draft({
      lines: [line(10_000)],
      milestones: [design, live],
      installments: [
        installment('Pelunasan', 1_000, { dueOn: '2027-03-31' }),
        installment('Uang muka', 5_000),
        installment('Installment 2', 4_000, { milestoneId: live.id }),
      ],
    });
    const [last, down, second] = content.installments;
    const { milestones } = planProject(content, TODAY);
    expect(milestones).toEqual([
      { title: 'Uang muka', dueOn: TODAY, amount: 5_000, billWhen: 'tanggal', sort: 0, sourceMilestoneId: null, sourceInstallmentId: down!.id },
      { title: 'Desain', dueOn: '2027-02-01', amount: null, billWhen: 'selesai', sort: 1, sourceMilestoneId: design.id, sourceInstallmentId: null },
      { title: 'Tayang', dueOn: null, amount: 4_000, billWhen: 'selesai', sort: 2, sourceMilestoneId: live.id, sourceInstallmentId: second!.id },
      { title: 'Pelunasan', dueOn: '2027-03-31', amount: 1_000, billWhen: 'tanggal', sort: 3, sourceMilestoneId: null, sourceInstallmentId: last!.id },
    ]);
  });

  it('keeps both amounts when two installments point to the same milestone', () => {
    const live = row({ title: 'Tayang', dueOn: '2027-02-01' });
    const content = draft({
      lines: [line(10_000)],
      milestones: [live],
      installments: [installment('Installment 1', 6_000, { milestoneId: live.id }), installment('Installment 2', 4_000, { milestoneId: live.id })],
    });
    expect(planProject(content, TODAY).milestones).toMatchObject([
      { title: 'Tayang', amount: 6_000, billWhen: 'selesai', dueOn: '2027-02-01', sourceMilestoneId: live.id },
      { title: 'Installment 2', amount: 4_000, billWhen: 'selesai', dueOn: '2027-02-01', sourceMilestoneId: live.id },
    ]);
  });

  it('bills exactly the one-time total, for every proposal that adds up', () => {
    let seed = 1;
    const random = (max: number) => (seed = (seed * 48_271) % 2_147_483_647) % max;
    for (let n = 0; n < 300; n += 1) {
      const milestones = Array.from({ length: random(5) }, (_, i) =>
        row({ title: `Milestone ${i}`, dueOn: random(2) ? '2027-02-01' : null }),
      );
      const installments = Array.from({ length: random(7) }, (_, i) =>
        installment(`Termin ${i}`, random(3) === 0 ? random(100) : 999_999_999_999 - random(1_000), {
          ...(milestones.length > 0 && random(2) && { milestoneId: milestones[random(milestones.length)]!.id }),
          ...(random(3) === 0 && { dueOn: '2027-03-31' }),
        }),
      );
      const content = draft({
        model: (['seed', 'grow', 'scale'] as const)[random(3)],
        units: [...UNIT_SLUGS],
        milestones,
        installments,
        lines: [
          ...installments.map(({ amount }) => line(amount, random(2) ? { kind: 'titipan', unit: null } : {})),
          line(5_000_000, { billing: 'bulanan' }),
        ],
        monthly: { startsOn: null, months: null, issueDay: 31 },
      });
      proposalDraftSchema.parse(content);
      const plan = planProject(content, TODAY);
      expect(sum(plan)).toBe(proposalTotals(content).once);
      const sources = plan.milestones.flatMap(({ sourceInstallmentId }) => sourceInstallmentId ?? []);
      expect(sources.sort()).toEqual(installments.map(({ id }) => id).sort());
      // Otherwise it would look like one that was added by hand.
      expect(plan.milestones.every((each) => each.sourceMilestoneId !== null || each.sourceInstallmentId !== null)).toBe(true);
      expect(plan.milestones.every(({ billWhen, dueOn }) => billWhen === 'selesai' || dueOn !== null)).toBe(true);
      expect(plan.milestones.map(({ sort }) => sort)).toEqual(plan.milestones.map((_, index) => index));
    }
  });

  it('refuses a proposal whose installments do not add up, instead of losing money', () => {
    expect(() => planProject(draft({ lines: [line(10_000)] }), TODAY)).toThrow(/add up/);
    expect(() => planProject(draft({ lines: [line(10_000)], installments: [installment('Lunas', 9_999)] }), TODAY)).toThrow(/add up/);
  });

  it('starts a monthly cycle for Grow only, in the month of the monthly billing or of the approval, whichever is later', () => {
    const monthly = { startsOn: '2027-03-15', months: 3, issueDay: 1 };
    const period = (overrides: Partial<ProposalDraft>) => planProject(draft(overrides), TODAY).period;
    expect(period({ model: 'grow', monthly })).toBe('2027-03');
    expect(period({ model: 'grow', monthly: { ...monthly, startsOn: null } })).toBe('2027-01');
    expect(period({ model: 'grow' })).toBe('2027-01');
    expect(period({ model: 'grow', monthly: { ...monthly, startsOn: '2026-10-01' } })).toBe('2027-01');
    for (const model of ['seed', 'scale'] as const) expect(period({ model, monthly })).toBeNull();
  });
});
