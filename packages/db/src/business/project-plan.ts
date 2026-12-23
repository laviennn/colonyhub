import {
  periodOf,
  proposalTotals,
  type BillWhen,
  type IsoDate,
  type Period,
  scopeGroups,
  type ProposalDraft,
  type UnitSlug,
} from '@colonyhub/content/business';

type PlannedMilestone = {
  title: string;
  dueOn: IsoDate | null;
  amount: number | null;
  billWhen: BillWhen;
  sort: number;
  sourceMilestoneId: string | null;
  sourceInstallmentId: string | null;
};

export type ProjectPlan = {
  deliverables: { unit: UnitSlug | null; title: string; sort: number; sourceScopeId: string }[];
  milestones: PlannedMilestone[];
  /** The month of the first cycle, or null when the project starts without one. */
  period: Period | null;
};

/**
 * What an approved proposal becomes. The work comes from its scope only. Prices, also of pass-through
 * costs, are no work: they are billed with the installments, and monthly ones with the retainer.
 *
 * Every installment ends up on exactly one milestone, with its whole amount. It is the milestone it
 * points to; when an earlier installment has that one already, and for an installment without one, it
 * gets a milestone of its own. What is due on approval comes first, then the steps of the work, then
 * what has a date of its own.
 *
 * Throws when that is not exactly the one-time total. `sendProposal` lets no such proposal through, and
 * a project that bills something else than the client approved must not come into being.
 */
export function planProject(content: ProposalDraft, today: IsoDate): ProjectPlan {
  const { model, milestones, installments, monthly } = content;
  const steps = new Set(milestones.map(({ id }) => id));
  const isStep = (id: string | null) => id !== null && steps.has(id);

  const onDate = (dueOn: IsoDate, { id, label, amount }: ProposalDraft['installments'][number]) =>
    ({ title: label, dueOn, amount, billWhen: 'tanggal', sourceMilestoneId: null, sourceInstallmentId: id }) as const;
  const separate = installments.filter(({ milestoneId }) => !isStep(milestoneId));
  const onApproval = separate.flatMap((row) => (row.dueOn === null ? [onDate(today, row)] : []));
  const later = separate.flatMap((row) => (row.dueOn === null ? [] : [onDate(row.dueOn, row)]));
  const ofWork = milestones.flatMap(({ id, title, dueOn }) => {
    const [first, ...others] = installments.filter(({ milestoneId }) => milestoneId === id);
    const step = {
      title,
      dueOn,
      amount: first?.amount ?? null,
      billWhen: 'selesai',
      sourceMilestoneId: id,
      sourceInstallmentId: first?.id ?? null,
    } as const;
    return [step, ...others.map((row) => ({ ...step, title: row.label, amount: row.amount, sourceInstallmentId: row.id }))];
  });
  const planned = [...onApproval, ...ofWork, ...later].map((row, sort) => ({ ...row, sort }));

  if (planned.reduce((sum, { amount }) => sum + (amount ?? 0), 0) !== proposalTotals(content).once) {
    throw new Error('The installments of this proposal do not add up to its one-time total.');
  }
  return {
    deliverables: scopeGroups(content)
      .flatMap(({ unit, rows }) => rows.map(({ id, text }) => ({ unit, title: text, sourceScopeId: id })))
      .map((row, sort) => ({ ...row, sort })),
    milestones: planned,
    // The billing can start later than the work, but no month before the approval can be the first one.
    period: firstPeriod(model, monthly?.startsOn && monthly.startsOn > today ? monthly.startsOn : today),
  };
}

/** Only Grow starts with a month of work. */
export function firstPeriod(model: ProposalDraft['model'], startsOn: IsoDate): Period | null {
  return model === 'grow' ? periodOf(startsOn) : null;
}
