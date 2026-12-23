import { z } from 'zod';
import { contactInputSchema } from './clients';
import { httpsUrlSchema, isoDateSchema, periodRange, shiftDate, weekOf, type IsoDate, type Period } from './common';
import { clearable, idSchema, line, paragraph, requiredLine } from './fields';
import { rupiahSchema } from './money';

/* ---------------------------------------------------------------- content */

export const CONTENT_CHANNELS = ['instagram', 'tiktok', 'youtube', 'linkedin', 'facebook', 'x', 'blog', 'lainnya'] as const;
export type ContentChannel = (typeof CONTENT_CHANNELS)[number];

export const CONTENT_FORMATS = ['feed', 'story', 'reels', 'video', 'artikel', 'lainnya'] as const;
export type ContentFormat = (typeof CONTENT_FORMATS)[number];

export const CONTENT_STATUSES = ['ide', 'dikerjakan', 'menunggu_klien', 'disetujui', 'dijadwalkan', 'tayang', 'batal'] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

/**
 * Content that waits for the client can be taken back or moved on by hand. There is no way back from
 * `dijadwalkan` to `disetujui`: that would hide that the client was skipped.
 */
const CONTENT_MOVES: Record<ContentStatus, readonly ContentStatus[]> = {
  ide: ['dikerjakan', 'batal'],
  dikerjakan: ['ide', 'menunggu_klien', 'disetujui', 'dijadwalkan', 'batal'],
  menunggu_klien: ['dikerjakan', 'disetujui', 'dijadwalkan', 'batal'],
  disetujui: ['dikerjakan', 'dijadwalkan', 'batal'],
  dijadwalkan: ['dikerjakan', 'tayang', 'batal'],
  tayang: ['dijadwalkan'],
  batal: [],
};

export function canMoveContent(from: ContentStatus, to: ContentStatus): boolean {
  return CONTENT_MOVES[from].includes(to);
}

const BEFORE_APPROVAL: readonly ContentStatus[] = ['ide', 'dikerjakan', 'menunggu_klien'];
const AFTER_APPROVAL: readonly ContentStatus[] = ['disetujui', 'dijadwalkan', 'tayang'];

/** Whether this move skips the approval of the client. */
export function contentMoveNeedsConfirm(from: ContentStatus, to: ContentStatus): boolean {
  return BEFORE_APPROVAL.includes(from) && AFTER_APPROVAL.includes(to);
}

export type CalendarDay<T> = { date: IsoDate; inMonth: boolean; items: T[] };

/** A month in weeks from Monday to Sunday, and what has no date yet. */
export function contentCalendar<T extends { plannedOn: IsoDate | null }>(
  period: Period,
  items: readonly T[],
): { weeks: CalendarDay<T>[][]; unplanned: T[] } {
  const { start, end } = periodRange(period);
  const weeks: CalendarDay<T>[][] = [];
  for (let monday = weekOf(start).start; monday <= end; monday = shiftDate(monday, { days: 7 })) {
    weeks.push(
      Array.from({ length: 7 }, (_, day) => {
        const date = shiftDate(monday, { days: day });
        return { date, inMonth: date >= start && date <= end, items: items.filter(({ plannedOn }) => plannedOn === date) };
      }),
    );
  }
  return { weeks, unplanned: items.filter(({ plannedOn }) => plannedOn === null) };
}

/** What a client reads about one item. An answer counts only for this `reviewRevision`. */
export type ContentSnapshotItem = {
  id: string;
  reviewRevision: number;
  channel: ContentChannel;
  format: ContentFormat;
  title: string;
  caption: string | null;
  assetUrl: string | null;
  plannedOn: IsoDate | null;
};
/** The items by date, those without one last. */
export type ContentSnapshot = { clientName: string; sentOn: IsoDate; items: ContentSnapshotItem[] };

/** Only these change what the client approves, so only these close a pending answer. */
export const REVIEWED_CONTENT_FIELDS = ['title', 'caption', 'assetUrl', 'plannedOn'] as const;

/* ---------------------------------------------------------------- creators */

export const KOL_PLATFORMS = ['instagram', 'tiktok', 'youtube', 'linkedin', 'facebook', 'x', 'lainnya'] as const;
export type KolPlatform = (typeof KOL_PLATFORMS)[number];

export const KOL_STATUSES = ['aktif', 'arsip'] as const;
export type KolStatus = (typeof KOL_STATUSES)[number];

export const CAMPAIGN_FUNDS = ['bisnis', 'titipan'] as const;
export type CampaignFund = (typeof CAMPAIGN_FUNDS)[number];

export const CAMPAIGN_STATUSES = ['rencana', 'berjalan', 'selesai', 'batal'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const PLACEMENT_STATUSES = ['ditawarkan', 'disepakati', 'tayang', 'dibayar', 'batal'] as const;
export type PlacementStatus = (typeof PLACEMENT_STATUSES)[number];

/** Only cancelling the expense takes `dibayar` back to `tayang`, so that is not a move. */
const PLACEMENT_MOVES: Record<PlacementStatus, readonly PlacementStatus[]> = {
  ditawarkan: ['disepakati', 'batal'],
  disepakati: ['ditawarkan', 'tayang', 'batal'],
  tayang: ['disepakati', 'dibayar', 'batal'],
  dibayar: [],
  batal: [],
};

export function canMovePlacement(from: PlacementStatus, to: PlacementStatus): boolean {
  return PLACEMENT_MOVES[from].includes(to);
}

/** The parts of a profile address that come before the name. */
const PATH_PREFIXES = ['in', 'company', 'c', 'user', 'channel'];
const YOUTUBE_CHANNEL_ID = /^UC[\w-]{22}$/;

/** `@Nama ` and the address of a profile both become `nama`. A channel id of YouTube keeps its capitals. */
export function normalizeHandle(platform: string, input: string): string {
  let handle = input.trim();
  const address = /^(?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}\/(.+)$/i.exec(handle);
  if (address) {
    const parts = address[1]!.split(/[?#]/)[0]!.split('/').filter(Boolean);
    handle = (PATH_PREFIXES.includes(parts[0]?.toLowerCase() ?? '') ? parts[1] : parts[0]) ?? '';
  }
  handle = handle.replace(/^@+/, '').trim();
  return platform === 'youtube' && YOUTUBE_CHANNEL_ID.test(handle) ? handle : handle.toLowerCase();
}

/* ---------------------------------------------------------------- schemas */

/* As in projects.ts: strict, a missing field keeps what is stored and an empty one clears it. */

const issue = (context: z.RefinementCtx, path: (string | number)[], message: string) =>
  context.addIssue({ code: z.ZodIssueCode.custom, path, message });

const DATE_REQUIRED = 'Isi tanggal rencana tayangnya dulu.';
const URL_REQUIRED = 'Isi tautan konten yang sudah tayang.';

export const contentItemInputSchema = z
  .object({
    clientId: idSchema,
    projectId: clearable(idSchema),
    channel: z.enum(CONTENT_CHANNELS),
    format: z.enum(CONTENT_FORMATS),
    title: requiredLine(200),
    brief: clearable(paragraph(5000)),
    caption: clearable(paragraph(5000)),
    assetUrl: clearable(httpsUrlSchema),
    /** A form may send back what is stored. Changing it is `moveContentItem`. */
    status: z.enum(CONTENT_STATUSES).optional(),
    plannedOn: clearable(isoDateSchema),
    plannedTime: clearable(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Isi jam seperti 09:30, dari 00:00 sampai 23:59.')),
    publishedUrl: clearable(httpsUrlSchema),
    assigneeId: clearable(idSchema),
  })
  .strict()
  .superRefine(({ status, plannedOn, publishedUrl }, context) => {
    if (status === 'dijadwalkan' && !plannedOn) issue(context, ['plannedOn'], DATE_REQUIRED);
    if (status === 'tayang' && !publishedUrl) issue(context, ['publishedUrl'], URL_REQUIRED);
  });
export type ContentItemInput = z.output<typeof contentItemInputSchema>;

export const contentMoveSchema = z
  .object({
    status: z.enum(CONTENT_STATUSES),
    publishedUrl: httpsUrlSchema.optional(),
    confirmSkipApproval: z.boolean().optional(),
  })
  .strict();
export type ContentMove = z.output<typeof contentMoveSchema>;

export const MAX_CONTENT_PER_LINK = 40;
export const contentReviewRequestSchema = z
  .object({
    clientId: idSchema,
    itemIds: z
      .array(idSchema)
      .min(1, 'Pilih paling sedikit satu konten.')
      .max(MAX_CONTENT_PER_LINK, `Paling banyak ${MAX_CONTENT_PER_LINK} konten dalam satu tautan.`)
      .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, 'Konten yang sama dipilih dua kali.'),
  })
  .strict();
export type ContentReviewRequest = z.output<typeof contentReviewRequestSchema>;

const platformAccountSchema = z
  .object({
    platform: z.enum(KOL_PLATFORMS),
    handle: z.string().max(500),
    followers: z.number().int().min(0).max(10_000_000_000).nullable().default(null),
    /** The day someone looked at the number. */
    followersAsOf: isoDateSchema.nullable().default(null),
  })
  .strict()
  .transform((account) => ({ ...account, handle: normalizeHandle(account.platform, account.handle) }))
  .superRefine(({ handle, followers, followersAsOf }, context) => {
    if (!/^[\p{L}\p{N}._-]{1,100}$/u.test(handle)) issue(context, ['handle'], 'Isi nama akun atau tautan profilnya.');
    if (followers !== null && followersAsOf === null) {
      issue(context, ['followersAsOf'], 'Isi tanggal jumlah pengikut ini dicatat.');
    }
  });
export type PlatformAccount = z.output<typeof platformAccountSchema>;

const rateSchema = z
  .object({ label: requiredLine(100), amount: rupiahSchema, validFrom: isoDateSchema })
  .strict();
export type KolRate = z.output<typeof rateSchema>;

export const kolInputSchema = z
  .object({
    name: requiredLine(160),
    platforms: z
      .array(platformAccountSchema)
      .max(20)
      .superRefine((accounts, context) => {
        const seen = new Set<string>();
        accounts.forEach(({ platform, handle }, index) => {
          if (seen.has(`${platform}:${handle}`)) issue(context, [index, 'handle'], 'Akun ini sudah ada di daftar.');
          seen.add(`${platform}:${handle}`);
        });
      }),
    niches: z
      .array(line(40).transform((niche) => niche.toLowerCase()))
      .max(20)
      .transform((niches) => [...new Set(niches.filter(Boolean))]),
    city: clearable(line(100)),
    email: contactInputSchema.shape.email,
    whatsappDigits: contactInputSchema.shape.whatsappDigits,
    /** Only with `finance:view`. */
    rates: z.array(rateSchema).max(30).optional(),
    notes: clearable(paragraph(5000)),
    /** `arsip` has a permission of its own: see `archiveKol`. */
    status: z.enum(KOL_STATUSES).optional(),
  })
  .strict();
export type KolInput = z.output<typeof kolInputSchema>;

export const campaignInputSchema = z
  .object({
    clientId: idSchema,
    projectId: clearable(idSchema),
    name: requiredLine(200),
    brief: paragraph(5000).optional(),
    startsOn: clearable(isoDateSchema),
    endsOn: clearable(isoDateSchema),
    /** Only with `finance:view`. */
    budget: rupiahSchema.nullable().optional(),
    /** `titipan`: the client gave the money for the fees, so they are no costs of colonyhub. */
    fund: z.enum(CAMPAIGN_FUNDS),
    status: z.enum(CAMPAIGN_STATUSES).optional(),
  })
  .strict()
  .superRefine(({ startsOn, endsOn }, context) => {
    if (startsOn && endsOn && endsOn < startsOn) issue(context, ['endsOn'], SOCIAL_MESSAGES.ends_before_start);
  });
export type CampaignInput = z.output<typeof campaignInputSchema>;

export const placementResultSchema = z
  .object({
    metric: requiredLine(100),
    value: requiredLine(60),
    /** Where the number comes from. Without it nobody can check it. */
    source: requiredLine(200),
    recordedOn: isoDateSchema,
  })
  .strict();
export type PlacementResult = z.output<typeof placementResultSchema>;

export const placementInputSchema = z
  .object({
    campaignId: idSchema,
    kolId: idSchema,
    deliverable: requiredLine(300),
    /** Only with `finance:view`. Rp0 is a real agreement, for example in exchange for a product. */
    agreedFee: rupiahSchema.nullable().optional(),
    /** `dibayar` is `payPlacement`. */
    status: z.enum(PLACEMENT_STATUSES).optional(),
    dueOn: clearable(isoDateSchema),
    postUrl: clearable(httpsUrlSchema),
    results: z.array(placementResultSchema).max(30).optional(),
  })
  .strict();
export type PlacementInput = z.output<typeof placementInputSchema>;

export const placementPaymentSchema = z.object({ spentOn: isoDateSchema, proofFileId: idSchema.nullable() }).strict();
export type PlacementPayment = z.output<typeof placementPaymentSchema>;

/* --------------------------------------------------------------- refusals */

/** What to tell the person whose change was refused, for every code. */
export const SOCIAL_MESSAGES = {
  client_fixed: 'Klien tidak bisa diganti setelah disimpan. Buat yang baru untuk klien lain.',
  project_not_found: 'Proyek ini tidak ada pada klien yang dipilih.',
  content_cancelled: 'Konten ini sudah dibatalkan, jadi tidak bisa diubah.',
  content_move_unavailable: 'Status konten ini tidak bisa langsung dipindahkan ke sana.',
  move_separately: 'Ubah status konten lewat tombol status, bukan lewat formulir ini.',
  cancel_separately: 'Batalkan konten lewat tombol Batalkan.',
  review_needs_request: 'Status Menunggu klien terisi sendiri saat konten dikirim ke klien untuk disetujui.',
  needs_confirm: 'Klien belum menyetujui konten ini. Konfirmasi untuk melanjutkan tanpa persetujuan klien.',
  planned_date_required: DATE_REQUIRED,
  published_url_required: URL_REQUIRED,
  content_not_found: 'Ada konten yang tidak ditemukan. Muat ulang halaman, lalu pilih lagi.',
  mixed_clients: 'Satu tautan hanya untuk konten milik satu klien.',
  content_not_ready: 'Hanya konten yang sedang dikerjakan atau menunggu klien yang bisa dikirim untuk disetujui.',
  content_not_waiting: 'Tidak ada lagi konten di tautan ini yang menunggu jawaban klien. Kirim lagi untuk membuat tautan.',
  kol_anonymized: 'Data kreator ini sudah dihapus, jadi tidak bisa diubah lagi.',
  kol_not_found: 'Kreator ini tidak ada. Pilih yang lain.',
  kol_archived: 'Kreator ini diarsipkan. Pilih yang masih aktif.',
  kol_fixed: 'Kreator hanya bisa diganti selama kerja samanya masih ditawarkan.',
  archive_separately: 'Arsipkan kreator lewat tombol Arsipkan, bukan lewat formulir ini.',
  kol_has_active_work: 'Kreator ini masih punya kerja sama yang belum selesai atau honor yang belum dibayar.',
  ends_before_start: 'Kampanye tidak boleh berakhir sebelum mulai.',
  campaign_closed: 'Kampanye ini sudah selesai atau dibatalkan, jadi tidak bisa menerima kerja sama baru.',
  campaign_has_payments: 'Sumber dana dan proyek tidak bisa diganti, karena sudah ada honor yang dibayar.',
  placement_move_unavailable: 'Status kerja sama ini tidak bisa langsung dipindahkan ke sana.',
  placement_paid: 'Honor ini sudah dibayar. Batalkan dulu pengeluarannya di Finance untuk mengubahnya.',
  pay_separately: 'Bayar honor lewat tombol Bayar honor, supaya pengeluarannya ikut tercatat.',
  fee_required: 'Isi honornya dulu. Tanpa honor, kerja sama hanya bisa berstatus ditawarkan.',
  nothing_to_pay: 'Honor kerja sama ini Rp0, jadi tidak ada yang perlu dibayar.',
  linked_to_kol: 'Pengeluaran ini membayar honor KOL. Batalkan pengeluarannya, lalu bayar honornya lagi dari kampanye.',
  finance_not_connected: 'Pembayaran honor belum terhubung ke Finance.',
} as const;
export type SocialRefusalCode = keyof typeof SOCIAL_MESSAGES;
