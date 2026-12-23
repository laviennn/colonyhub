import { z } from 'zod';
import { contactInputSchema } from './clients';
import { httpsUrlSchema, isoDateSchema, periodSchema, UNIT_SLUGS, type IsoDate, type Model, type Period, type UnitSlug } from './common';
import { clearable, idSchema, paragraph, requiredLine, requiredParagraph, unitsSchema } from './fields';
import { rupiahSchema } from './money';

/** In the order the work goes through them, as the public site describes it. */
export const PROJECT_STAGES = ['discover', 'define', 'create', 'improve'] as const;
export type ProjectStage = (typeof PROJECT_STAGES)[number];

/** A project moves between these two until someone closes or cancels it. */
export const OPEN_PROJECT_STATUSES = ['berjalan', 'jeda'] as const;
export type OpenProjectStatus = (typeof OPEN_PROJECT_STATUSES)[number];
/** Nothing of such a project changes. One that is `selesai` can be opened again, `batal` is final. */
export const CLOSED_PROJECT_STATUSES = ['selesai', 'batal'] as const;
export const PROJECT_STATUSES = [...OPEN_PROJECT_STATUSES, ...CLOSED_PROJECT_STATUSES] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** `review` means that the client was asked to approve it. */
export const DELIVERABLE_STATUSES = ['belum', 'dikerjakan', 'review', 'selesai'] as const;
export type DeliverableStatus = (typeof DELIVERABLE_STATUSES)[number];

export const MILESTONE_STATUSES = ['belum', 'selesai'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

/** Whether an amount can be billed once the milestone is finished, or from its date on. */
export const BILL_WHEN = ['selesai', 'tanggal'] as const;
export type BillWhen = (typeof BILL_WHEN)[number];

export const CYCLE_STATUSES = ['berjalan', 'selesai'] as const;
export type CycleStatus = (typeof CYCLE_STATUSES)[number];

export const TEAM_KINDS = ['tim', 'freelancer'] as const;
export type TeamKind = (typeof TEAM_KINDS)[number];

export const TEAM_STATUSES = ['aktif', 'nonaktif'] as const;
export type TeamStatus = (typeof TEAM_STATUSES)[number];

export const RATE_UNITS = ['proyek', 'bulan', 'jam'] as const;
export type RateUnit = (typeof RATE_UNITS)[number];

/* ------------------------------------------------------------------ rules */

/** Grow continues with what is already there. */
export function initialStage(model: Model): ProjectStage {
  return model === 'grow' ? 'improve' : 'discover';
}

export type TeamLoadState = 'longgar' | 'penuh' | 'berlebih';

export function teamLoadState(active: number, max: number): TeamLoadState {
  if (active > max) return 'berlebih';
  return active === max ? 'penuh' : 'longgar';
}

/** Whether this work has to go to someone else, because the person who has it stopped. */
export function needsNewAssignee(assignee: TeamStatus | null, work: DeliverableStatus): boolean {
  return assignee === 'nonaktif' && work !== 'selesai';
}

/** One project on the board. It never holds an amount. */
export type ProjectCard = {
  id: string;
  clientId: string;
  clientName: string;
  name: string;
  model: Model;
  units: UnitSlug[];
  stage: ProjectStage;
  status: ProjectStatus;
  leadMemberId: string | null;
  leadMemberName: string | null;
  startOn: IsoDate;
  dueOn: IsoDate | null;
  closedOn: IsoDate | null;
  revision: number;
  deliverables: { done: number; total: number };
  /** The latest month of a project with monthly cycles. */
  latestPeriod: Period | null;
};

const byName = new Intl.Collator('id', { sensitivity: 'base', numeric: true });

/** The nearest date first, so what is overdue comes on top, and cards without a date last. */
export function projectCardOrder(a: ProjectCard, b: ProjectCard): number {
  if (a.dueOn !== b.dueOn) {
    if (a.dueOn === null) return 1;
    if (b.dueOn === null) return -1;
    return a.dueOn < b.dueOn ? -1 : 1;
  }
  return byName.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/* ---------------------------------------------------------------- schemas */

/*
 * As in clients.ts: strict, and without defaults. With an update a missing field keeps what is stored,
 * and an empty one clears it. For `amount`, `defaultRate` and `rateUnit` that is what protects them when
 * someone saves a form who may not see them.
 */

const unitSchema = z.enum(UNIT_SLUGS);
const someUnitsSchema = unitsSchema.refine((units) => units.length > 0, 'Pilih paling sedikit satu unit.');
const nameSchema = requiredLine(200);
/** The place in a list. Left out, a new row comes last. */
const sortSchema = z.number().int().min(0).max(10_000);
/** Rp0 would look like something to bill, so no amount is null. */
const amountSchema = rupiahSchema.refine((amount) => amount !== 0, 'Isi nominal di atas Rp0, atau kosongkan.');

/** A project without a proposal. One with a proposal is made by the approval of the client. */
export const projectInputSchema = z
  .object({
    clientId: idSchema,
    leadId: clearable(idSchema),
    name: nameSchema,
    model: z.enum(['seed', 'grow', 'scale']),
    units: someUnitsSchema,
    leadMemberId: clearable(idSchema),
    startOn: isoDateSchema,
    dueOn: clearable(isoDateSchema),
    notes: clearable(paragraph(5000)),
  })
  .strict();
export type ProjectInput = z.output<typeof projectInputSchema>;

/** Closing and cancelling have rules of their own, so they are not a patch. */
export const projectPatchSchema = z
  .object({
    name: nameSchema.optional(),
    units: someUnitsSchema.optional(),
    stage: z.enum(PROJECT_STAGES).optional(),
    status: z.enum(OPEN_PROJECT_STATUSES).optional(),
    leadMemberId: clearable(idSchema),
    startOn: isoDateSchema.optional(),
    dueOn: clearable(isoDateSchema),
    notes: clearable(paragraph(5000)),
  })
  .strict()
  .superRefine((patch, context) => {
    if (Object.values(patch).every((value) => value === undefined)) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'Belum ada yang diubah.' });
    }
  });
export type ProjectPatch = z.output<typeof projectPatchSchema>;

/**
 * How much of a project is unfinished: the refusal `open_items` brings it, and the confirmation sends it
 * back. When it is something else by then, someone has not seen what they are confirming.
 */
export const openItemsSchema = z
  .object({ deliverables: z.number().int().min(0), milestones: z.number().int().min(0) })
  .strict();
export type OpenItems = z.output<typeof openItemsSchema>;

export const projectCloseSchema = z.object({ confirmOpenItems: openItemsSchema.optional() }).strict();
export type ProjectClose = z.output<typeof projectCloseSchema>;
export const projectCancelSchema = projectCloseSchema.extend({ reason: requiredParagraph(500) });
export type ProjectCancel = z.output<typeof projectCancelSchema>;

/** The title is as long as a line in the scope of a proposal, because that is where most come from. */
export const deliverableInputSchema = z
  .object({
    unit: unitSchema,
    title: requiredLine(500),
    status: z.enum(DELIVERABLE_STATUSES).optional(),
    assigneeId: clearable(idSchema),
    dueOn: clearable(isoDateSchema),
    linkUrl: clearable(httpsUrlSchema),
    sort: sortSchema.optional(),
  })
  .strict();
export type DeliverableInput = z.output<typeof deliverableInputSchema>;

/** Finishing one is an action of its own, because its amount can be billed from then on. */
export const milestoneInputSchema = z
  .object({
    title: nameSchema,
    dueOn: clearable(isoDateSchema),
    /** Only with `finance:view`, and so is when it is billed: see `milestoneMoneyFields`. */
    amount: amountSchema.nullable().optional(),
    billWhen: z.enum(BILL_WHEN).optional(),
    sort: sortSchema.optional(),
  })
  .strict();
export type MilestoneInput = z.output<typeof milestoneInputSchema>;

export const reviewPointInputSchema = z
  .object({ title: nameSchema, plannedOn: isoDateSchema, doneOn: clearable(isoDateSchema) })
  .strict();
export type ReviewPointInput = z.output<typeof reviewPointInputSchema>;

export const projectLinkSchema = z.object({ label: requiredLine(100), url: httpsUrlSchema }).strict();
export type ProjectLinkInput = z.output<typeof projectLinkSchema>;

export const cycleInputSchema = z
  .object({
    period: periodSchema,
    focus: requiredLine(300),
    status: z.enum(CYCLE_STATUSES).optional(),
    summary: clearable(paragraph(5000)),
  })
  .strict();
export type CycleInput = z.output<typeof cycleInputSchema>;

export const teamMemberInputSchema = z
  .object({
    name: requiredLine(160),
    kind: z.enum(TEAM_KINDS),
    /** The account of this person. One account belongs to one member at most. */
    userId: clearable(idSchema),
    units: unitsSchema,
    /** How many deliverables this person can work on at once. */
    maxActive: z.number().int().min(1, 'Isi angka dari 1 sampai 50.').max(50, 'Isi angka dari 1 sampai 50.').optional(),
    /** Only with `finance:view`, like `rateUnit`: another unit makes it another rate. */
    defaultRate: rupiahSchema.nullable().optional(),
    rateUnit: z.enum(RATE_UNITS).nullable().optional(),
    email: contactInputSchema.shape.email,
    whatsappDigits: contactInputSchema.shape.whatsappDigits,
    status: z.enum(TEAM_STATUSES).optional(),
  })
  .strict()
  .superRefine(({ defaultRate, rateUnit }, context) => {
    if (typeof defaultRate !== 'number' || rateUnit !== null) return;
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['rateUnit'],
      message: 'Pilih tarif ini per proyek, per bulan, atau per jam.',
    });
  });
export type TeamMemberInput = z.output<typeof teamMemberInputSchema>;

/* --------------------------------------------------------------- refusals */

/** What to tell the person whose change was refused, for every code. */
export const PROJECT_MESSAGES = {
  project_closed: 'Proyek ini sudah selesai atau dibatalkan, jadi tidak bisa diubah. Proyek yang selesai bisa dibuka lagi.',
  project_open: 'Proyek ini masih terbuka.',
  project_cancelled: 'Proyek yang dibatalkan tidak bisa dibuka lagi. Buat proyek baru bila pekerjaannya dilanjutkan.',
  open_items:
    'Masih ada deliverable atau milestone yang belum selesai. Milestone yang ditagih setelah selesai tidak akan bisa ditagih. Selesaikan dulu, atau konfirmasi untuk melanjutkan.',
  cancel_reason_required: 'Tulis alasan proyek ini dibatalkan.',
  due_before_start: 'Tenggat proyek tidak boleh lebih awal dari tanggal mulainya.',
  lead_not_found: 'Prospek ini tidak ada pada klien yang dipilih.',
  member_not_found: 'Anggota tim ini tidak ada. Pilih yang lain.',
  member_inactive: 'Anggota tim ini nonaktif. Pilih yang masih aktif.',
  member_deactivate_separately: 'Nonaktifkan anggota tim lewat tombol Nonaktifkan, bukan lewat formulir ini.',
  member_deactivated: 'Anggota tim ini sudah nonaktif.',
  account_not_found: 'Akun ini tidak ada atau nonaktif. Pilih yang lain.',
  account_taken: 'Akun ini sudah tertaut ke anggota tim lain.',
  rate_incomplete: 'Isi tarif dan satuannya, atau kosongkan keduanya.',
  review_needs_request: 'Status Review terisi sendiri saat hasilnya dikirim ke klien untuk disetujui.',
  review_pending: 'Hasil ini sudah dikirim ke klien dan menunggu jawabannya. Buat tautan baru bila tautannya hilang.',
  deliverable_finished: 'Deliverable ini sudah selesai. Ubah dulu statusnya bila hasilnya perlu disetujui lagi.',
  result_link_required: 'Isi dulu tautan hasilnya, karena itu yang dibuka klien.',
  review_point_not_found: 'Titik review ini tidak ada di proyek ini.',
  deliverable_not_waiting: 'Deliverable ini tidak sedang menunggu jawaban klien. Minta persetujuan lagi untuk membuat tautan.',
  unit_not_in_project: 'Unit ini tidak ada di proyek ini. Pilih yang lain, atau tambahkan dulu ke proyeknya.',
  unit_in_use: 'Unit ini masih dipakai deliverable di proyek ini. Pindahkan deliverable-nya ke unit lain atau hapus dulu.',
  milestone_completed: 'Milestone ini sudah selesai.',
  milestone_open: 'Milestone ini belum selesai.',
  milestone_locked: 'Milestone yang sudah selesai tidak bisa diubah atau dihapus. Buka lagi dulu.',
  milestone_billed: 'Milestone ini sudah masuk invoice. Batalkan dulu invoice-nya.',
  item_from_proposal: 'Bagian ini berasal dari proposal yang disetujui klien, jadi tidak bisa dihapus.',
  item_seen_by_client: 'Bagian ini sudah pernah dikirim ke klien, jadi tidak bisa dihapus.',
  milestone_date_required: 'Isi tanggal milestone ini, karena nominalnya ditagih menurut tanggal.',
  date_in_future: 'Isi tanggal saat ini sudah dilakukan, paling lambat hari ini.',
  cycles_unavailable: 'Siklus bulanan hanya untuk proyek Grow dan Scale.',
  cycle_exists: 'Bulan ini sudah punya siklus di proyek ini.',
  finance_required: 'Nominal dan waktu penagihan hanya bisa diubah oleh pengguna dengan izin Finance.',
} as const;
export type ProjectRefusalCode = keyof typeof PROJECT_MESSAGES;
