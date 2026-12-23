import { describe, expect, it } from 'vitest';
import {
  cycleInputSchema,
  deliverableInputSchema,
  initialStage,
  milestoneInputSchema,
  projectCancelSchema,
  projectCardOrder,
  projectCloseSchema,
  projectInputSchema,
  projectLinkSchema,
  projectPatchSchema,
  reviewPointInputSchema,
  teamLoadState,
  needsNewAssignee,
  teamMemberInputSchema,
  weekOf,
  type ProjectCard,
  type z,
} from '../business';

const ID = '7f1d3a52-0c1b-4c53-9a35-2f3f5e0f8a11';
const project = { clientId: ID, name: 'Website baru', model: 'seed', units: ['creative'], startOn: '2027-01-08' };
const deliverable = { unit: 'creative', title: 'Logo' };
const milestone = { title: 'Website tayang' };
const member = { name: 'Rina Contoh', kind: 'tim', units: ['creative'] };

/** The fields a schema complains about; empty when it accepts the value. */
function refused(schema: z.ZodTypeAny, value: unknown): string[] {
  const result = schema.safeParse(value);
  if (result.success) return [];
  return result.error.issues.flatMap((issue) =>
    issue.code === 'unrecognized_keys' ? issue.keys : [issue.path.join('.')],
  );
}

describe('project rules', () => {
  it('starts Grow in improve and the others in discover', () => {
    expect((['seed', 'grow', 'scale'] as const).map(initialStage)).toEqual(['discover', 'improve', 'discover']);
  });

  it('calls someone full at the limit and overloaded above it', () => {
    expect([0, 4, 5, 6].map((active) => teamLoadState(active, 5))).toEqual(['longgar', 'longgar', 'penuh', 'berlebih']);
  });

  it('puts the most overdue card on top and cards without a date last, then goes by name', () => {
    const card = (name: string, dueOn: string | null, id = name) => ({ id, name, dueOn }) as ProjectCard;
    const cards = [
      card('Zeta', null),
      card('alfa', null),
      card('Nanti', '2027-02-01'),
      card('Terlambat', '2026-12-01'),
      card('beta', '2027-01-20', 'b'),
      card('Beta', '2027-01-20', 'a'),
      card('Alfa', '2027-01-20'),
    ];
    const expected = ['Terlambat', 'Alfa', 'a', 'b', 'Nanti', 'alfa', 'Zeta'];
    expect([...cards].sort(projectCardOrder).map(({ id }) => id)).toEqual(expected);
    expect([...cards].reverse().sort(projectCardOrder).map(({ id }) => id)).toEqual(expected);
  });
});

describe('project schemas', () => {
  it('take the smallest input, without filling anything in', () => {
    expect(projectInputSchema.parse(project)).toEqual(project);
    expect(deliverableInputSchema.parse(deliverable)).toEqual(deliverable);
    expect(milestoneInputSchema.parse(milestone)).toEqual(milestone);
    expect(teamMemberInputSchema.parse(member)).toEqual(member);
    expect(reviewPointInputSchema.parse({ title: 'Tinjau', plannedOn: '2027-01-08' })).toBeTruthy();
    expect(projectLinkSchema.parse({ label: 'Figma', url: 'https://contoh.test/a' })).toBeTruthy();
    expect(cycleInputSchema.parse({ period: '2027-01', focus: 'Iklan' })).toBeTruthy();
  });

  it('refuse fields they do not know', () => {
    for (const [schema, value] of [
      [projectInputSchema, project],
      [projectPatchSchema, { name: 'Baru' }],
      [deliverableInputSchema, deliverable],
      [milestoneInputSchema, milestone],
      [reviewPointInputSchema, { title: 'Tinjau', plannedOn: '2027-01-08' }],
      [projectLinkSchema, { label: 'Figma', url: 'https://contoh.test' }],
      [cycleInputSchema, { period: '2027-01', focus: 'Iklan' }],
      [teamMemberInputSchema, member],
    ] as const) {
      expect(refused(schema, { ...value, asing: 1 })).toEqual(['asing']);
    }
  });

  it('never close or cancel a project with a patch, and never change what it is based on', () => {
    for (const status of ['berjalan', 'jeda']) expect(refused(projectPatchSchema, { status })).toEqual([]);
    for (const status of ['selesai', 'batal']) expect(refused(projectPatchSchema, { status })).toEqual(['status']);
    expect(refused(projectPatchSchema, {})).toEqual(['']);
    expect(refused(projectPatchSchema, { name: 'Baru', model: 'grow', clientId: ID, closedOn: '2027-01-08' })).toEqual([
      'model',
      'clientId',
      'closedOn',
    ]);
    expect(refused(projectPatchSchema, { stage: 'selesai' })).toEqual(['stage']);
    expect(refused(projectPatchSchema, { units: [] })).toEqual(['units']);
    expect(projectPatchSchema.parse({ dueOn: '', leadMemberId: null, notes: ' ' })).toEqual({
      dueOn: null,
      leadMemberId: null,
      notes: null,
    });
    expect(refused(projectCancelSchema, { reason: '  ' })).toEqual(['reason']);
  });

  it('confirm unfinished work by how much there is, never with a plain yes', () => {
    const confirmOpenItems = { deliverables: 2, milestones: 0 };
    for (const [schema, input] of [[projectCloseSchema, {}], [projectCancelSchema, { reason: 'Klien berhenti' }]] as const) {
      expect(refused(schema, input)).toEqual([]);
      expect(schema.parse({ ...input, confirmOpenItems })).toEqual({ ...input, confirmOpenItems });
      for (const wrong of [true, { deliverables: 2 }, { deliverables: -1, milestones: 0 }, { deliverables: 0.5, milestones: 0 }]) {
        expect(refused(schema, { ...input, confirmOpenItems: wrong })).not.toEqual([]);
      }
    }
  });

  it('take an empty choice of a lead as none', () => {
    expect(projectInputSchema.parse({ ...project, leadId: '' }).leadId).toBeNull();
    expect(refused(projectInputSchema, { ...project, leadId: 'x' })).toEqual(['leadId']);
  });

  it('take whole Rupiah for a milestone, or null for none, but never Rp0', () => {
    for (const amount of [1, 1_000_000_000_000, null]) expect(refused(milestoneInputSchema, { ...milestone, amount })).toEqual([]);
    for (const amount of [0, -1, 1.5, '5', 1_000_000_000_001]) {
      expect(refused(milestoneInputSchema, { ...milestone, amount })).toEqual(['amount']);
    }
  });

  it('take every text that a proposal can bring', () => {
    const text = 'x'.repeat(500);
    expect(refused(deliverableInputSchema, { unit: 'creative', title: text })).toEqual([]);
    expect(refused(deliverableInputSchema, { unit: 'creative', title: `${text}x` })).toEqual(['title']);
    expect(refused(projectPatchSchema, { name: 'x'.repeat(200) })).toEqual([]);
    expect(refused(milestoneInputSchema, { title: 'x'.repeat(200) })).toEqual([]);
  });

  it('take links that are safe to open only', () => {
    for (const url of ['http://contoh.test', 'javascript:alert(1)', 'https://user:pass@contoh.test']) {
      expect(refused(projectLinkSchema, { label: 'Figma', url })).toEqual(['url']);
      expect(refused(deliverableInputSchema, { ...deliverable, linkUrl: url })).toEqual(['linkUrl']);
    }
    expect(deliverableInputSchema.parse({ ...deliverable, linkUrl: '' }).linkUrl).toBeNull();
  });

  it('take a team member with limits, a number and a rate that says what it is for', () => {
    expect(teamMemberInputSchema.parse({ ...member, whatsappDigits: '0812-3456-7890', email: ' RINA@contoh.test ' })).toMatchObject({
      whatsappDigits: '6281234567890',
      email: 'rina@contoh.test',
    });
    for (const maxActive of [1, 50]) expect(refused(teamMemberInputSchema, { ...member, maxActive })).toEqual([]);
    for (const maxActive of [0, 51, 1.5]) expect(refused(teamMemberInputSchema, { ...member, maxActive })).toEqual(['maxActive']);
    expect(refused(teamMemberInputSchema, { ...member, defaultRate: 100_000, rateUnit: 'jam' })).toEqual([]);
    expect(refused(teamMemberInputSchema, { ...member, defaultRate: 100_000, rateUnit: null })).toEqual(['rateUnit']);
    // Only the storage knows whether there is a unit already.
    expect(refused(teamMemberInputSchema, { ...member, defaultRate: 100_000 })).toEqual([]);
  });
});

it('weekOf goes from Monday to Sunday, also over a new year', () => {
  for (const day of ['2026-12-28', '2026-12-31', '2027-01-03']) expect(weekOf(day)).toEqual({ start: '2026-12-28', end: '2027-01-03' });
  expect(weekOf('2027-01-04').start).toBe('2027-01-04');
});

it('needsNewAssignee marks unfinished work of someone who stopped', () => {
  expect(needsNewAssignee('nonaktif', 'belum')).toBe(true);
  expect([needsNewAssignee('nonaktif', 'selesai'), needsNewAssignee('aktif', 'belum'), needsNewAssignee(null, 'belum')]).toEqual([false, false, false]);
});
