import { z } from 'zod';
import { periodSchema, UNIT_SLUGS, type IsoDate, type Period, type UnitSlug } from './common';
import { clearable, idSchema, line, paragraph, requiredLine, requiredParagraph, unitsSchema } from './fields';

/* Reports for clients, the portfolio of the public site and testimonials (phase 7). */

const REQUIRED = 'Wajib diisi.';

/* ---------------------------------------------------------------- reports */

export const REPORT_STATUSES = ['draft', 'dibagikan'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export type ReportMetric = { label: string; value: string; previous: string | null; source: string };
export type ReportContent = { metrics: ReportMetric[]; result: string; cause: string; nextSteps: string[] };

/** What the client reads. It never changes: editing the report closes the link. */
export type ReportSnapshot = {
  clientName: string;
  projectName: string;
  period: Period;
  sharedOn: IsoDate;
  content: ReportContent;
};

const optionalLine = (max: number) => clearable(line(max)).transform((text) => text ?? null);

const reportFields = {
  metrics: z
    .array(
      z
        .object({ label: requiredLine(120), value: requiredLine(60), previous: optionalLine(60), source: line(200) })
        .strict(),
    )
    .max(30, 'Paling banyak 30 angka.'),
  result: paragraph(12_000),
  cause: paragraph(12_000),
  nextSteps: z.array(requiredLine(400)).max(20, 'Paling banyak 20 langkah.'),
};

/** What can be stored while someone is still writing. `reportContentSchema` is what a client may get. */
export const reportDraftSchema: z.ZodType<ReportContent, z.ZodTypeDef, unknown> = z.object(reportFields).strict();

export const reportContentSchema: z.ZodType<ReportContent, z.ZodTypeDef, unknown> = reportDraftSchema.superRefine(
  ({ metrics, result, cause, nextSteps }, context) => {
    const miss = (path: (string | number)[], message = REQUIRED) =>
      context.addIssue({ code: z.ZodIssueCode.custom, path, message });
    metrics.forEach(({ source }, index) => {
      if (!source) miss(['metrics', index, 'source'], 'Isi sumber angka ini, misalnya "GA4, 1 sampai 31 Januari 2027".');
    });
    if (!result) miss(['result']);
    if (!cause) miss(['cause']);
    if (nextSteps.length === 0) miss(['nextSteps'], 'Isi minimal satu langkah berikutnya.');
  },
);

export const REPORT_READING_LIMIT = 5;
const WORDS_PER_MINUTE = 200;

/** Everything the client reads, at 200 words a minute, rounded up. */
export function reportReadingMinutes({ metrics, result, cause, nextSteps }: ReportContent): number {
  const texts = [result, cause, ...nextSteps, ...metrics.flatMap(({ label, value, previous, source }) => [label, value, previous ?? '', source])];
  const words = texts.reduce((sum, text) => sum + (text.match(/\S+/g)?.length ?? 0), 0);
  return Math.ceil(words / WORDS_PER_MINUTE);
}

/** The content comes next to the project and the month, so a message finds its field by its own name. */
export const reportInputSchema = z.object({ projectId: idSchema, period: periodSchema, ...reportFields }).strict();
export type ReportInput = { projectId: string; period: Period; content: ReportContent };

/* ---------------------------------------------------------------- portfolio */

export const WORK_KINDS = ['client', 'internal', 'concept'] as const;
export type WorkKind = (typeof WORK_KINDS)[number];
/** The status of a row in `projects`, as the public site already had it. */
export type WorkStatus = 'draft' | 'review' | 'published' | 'archived';

const LANGUAGES = ['en', 'id'] as const;
type Language = (typeof LANGUAGES)[number];

/** `src` is empty and `fileId` null when the image was removed from the public store. */
export type WorkImage = { fileId: string | null; src: string; width: number; height: number; alt: Record<Language, string> };
export type WorkOutcome = { text: string; source: string };
export type WorkText = {
  title: string;
  summary: string;
  challenge: string;
  approach: string;
  execution: string;
  outcomes: WorkOutcome[];
};
export type PortfolioBody = Record<Language, WorkText>;

export type PortfolioSnapshot = {
  slug: string;
  kind: WorkKind;
  /** Null for own work, and when the client wants to stay unnamed. */
  clientName: string | null;
  year: number | null;
  serviceSlugs: UnitSlug[];
  heroImage: WorkImage;
  gallery: WorkImage[];
  body: PortfolioBody;
};
export type PortfolioDraft = Omit<PortfolioSnapshot, 'heroImage'> & { heroImage: WorkImage | null };

/** What the client reads before giving permission. */
export type PortfolioReviewSnapshot = { clientName: string; sentOn: IsoDate; work: PortfolioSnapshot };
export const portfolioAnswerSchema = z.object({ showClientName: z.boolean() }).strict();

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const slugSchema = z
  .string()
  .trim()
  .min(3, 'Paling pendek 3 karakter.')
  .max(80, 'Paling panjang 80 karakter.')
  .regex(SLUG_RE, 'Pakai huruf kecil, angka, dan tanda hubung.');

export function slugOf(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '');
  return slug.length < 3 ? 'work' : slug;
}

const inBoth = <T extends z.ZodTypeAny>(schema: T) => z.object({ en: schema, id: schema }).strict();
const imageInputSchema = z
  .object({
    fileId: idSchema.nullable(),
    width: z.number().int().min(1).max(20_000),
    height: z.number().int().min(1).max(20_000),
    alt: inBoth(line(200)),
  })
  .strict();
export type WorkImageInput = z.output<typeof imageInputSchema>;

const workText = (text: (max: number) => z.ZodType<string, z.ZodTypeDef, string>, prose: typeof text) =>
  z
    .object({
      title: text(120),
      summary: text(300),
      challenge: prose(5000),
      approach: prose(5000),
      execution: prose(5000),
      outcomes: z.array(z.object({ text: text(300), source: text(200) }).strict()).max(12, 'Paling banyak 12 hasil.'),
    })
    .strict();

const workFields = {
  slug: slugSchema,
  clientName: optionalLine(120),
  year: z.number().int().min(2000, 'Tahun tidak valid.').max(2100, 'Tahun tidak valid.').nullable(),
  serviceSlugs: unitsSchema,
};

/** What the editor sends. The address of an image comes from the server. */
export const portfolioInputSchema = z
  .object({
    ...workFields,
    heroImage: imageInputSchema.nullable(),
    gallery: z.array(imageInputSchema).max(12, 'Paling banyak 12 gambar.'),
    body: inBoth(workText(line, paragraph)),
    permissionNote: clearable(paragraph(500)).transform((text) => text ?? null),
  })
  .strict();
export type PortfolioInput = z.output<typeof portfolioInputSchema>;

const imageSchema = imageInputSchema.extend({
  fileId: z.string().uuid(),
  src: z.string().min(1),
  alt: inBoth(requiredLine(200)),
});

/** What a client may be asked to permit, and what may be published. */
export const portfolioSnapshotSchema: z.ZodType<PortfolioSnapshot, z.ZodTypeDef, unknown> = z
  .object({
    ...workFields,
    kind: z.enum(WORK_KINDS),
    serviceSlugs: unitsSchema.refine((units) => units.length > 0, 'Pilih minimal satu unit.'),
    heroImage: imageSchema,
    gallery: z.array(imageSchema).max(12),
    body: inBoth(workText(requiredLine, requiredParagraph)),
  })
  .strict()
  .superRefine(({ body }, context) => {
    if (body.en.outcomes.length === body.id.outcomes.length) return;
    const shorter = body.en.outcomes.length < body.id.outcomes.length ? 'en' : 'id';
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['body', shorter, 'outcomes'],
      message: 'Jumlah hasil dalam bahasa Inggris dan Indonesia harus sama.',
    });
  });

/** What keeps a draft from the client and from the site, by path. Null when nothing does. */
export function portfolioProblems(
  draft: PortfolioDraft,
): { code: 'locale_incomplete' | 'outcome_source_missing' | 'image_missing' | 'portfolio_incomplete'; issues: Record<string, string> } | null {
  const checked = portfolioSnapshotSchema.safeParse(draft);
  if (checked.success) return null;
  const issues: Record<string, string> = {};
  if (!draft.heroImage) issues.heroImage = 'Unggah gambar utama.';
  for (const { path, message } of checked.error.issues) {
    const image = path[0] === 'heroImage' || path[0] === 'gallery';
    if (path[0] === 'heroImage' && !draft.heroImage) continue;
    const isFile = image && (path.at(-1) === 'src' || path.at(-1) === 'fileId');
    const field = (isFile ? path.slice(0, -1) : path).join('.');
    issues[field] ??= isFile ? 'Unggah ulang gambar ini.' : message;
  }
  const fields = Object.keys(issues);
  const isSource = (field: string) => /^body\..*\.source$/.test(field);
  const isImage = (field: string) => /^(heroImage|gallery\.\d+)$/.test(field);
  const isText = (field: string) => /^body\.|\.alt\./.test(field) && !isSource(field);
  const code = fields.some(isText)
    ? 'locale_incomplete'
    : fields.some(isSource)
      ? 'outcome_source_missing'
      : fields.some(isImage)
        ? 'image_missing'
        : 'portfolio_incomplete';
  return { code, issues };
}

export const ownWorkSchema = z.object({ kind: z.enum(['internal', 'concept']), title: requiredLine(120) }).strict();
export type OwnWorkInput = z.output<typeof ownWorkSchema>;
/** Work for a client starts from its project. */
export const newWorkSchema = z.union([
  z.object({ kind: z.literal('client'), clientProjectId: idSchema }).strict(),
  ownWorkSchema,
]);

export type PublicImage = { src: string; width: number; height: number; alt: string };
export type PublicWorkItem = {
  slug: string;
  kind: WorkKind;
  clientName: string | null;
  year: number | null;
  serviceSlugs: UnitSlug[];
  title: string;
  summary: string;
  heroImage: PublicImage;
  /** When this version came on the site. */
  publishedAt: string;
};
export type PublicWorkDetail = PublicWorkItem &
  Pick<WorkText, 'challenge' | 'approach' | 'execution' | 'outcomes'> & { gallery: PublicImage[] };

/* ---------------------------------------------------------------- testimonials */

export const TESTIMONIAL_STATUSES = ['diminta', 'diterima', 'terbit', 'ditarik'] as const;
export type TestimonialStatus = (typeof TESTIMONIAL_STATUSES)[number];

/** What the client reads before writing a quote. */
export type TestimonialSnapshot = {
  clientName: string;
  projectName: string | null;
  units: UnitSlug[];
  sentOn: IsoDate;
};

export const QUOTE_LIMITS = { min: 20, max: 600 } as const;

export const testimonialSubmissionSchema = z
  .object({
    quote: paragraph(QUOTE_LIMITS.max).refine(
      (text) => text.length >= QUOTE_LIMITS.min,
      `Paling pendek ${QUOTE_LIMITS.min} karakter.`,
    ),
    personName: requiredLine(120),
    personRole: optionalLine(120),
    consent: z.literal(true),
  })
  .strict();
export type TestimonialSubmission = z.output<typeof testimonialSubmissionSchema>;

export const testimonialRequestSchema = z
  .object({
    clientId: idSchema,
    clientProjectId: idSchema.nullable(),
    units: z
      .array(z.enum(UNIT_SLUGS))
      .min(1, 'Pilih minimal satu unit.')
      .refine((units) => new Set(units).size === units.length, 'Unit tidak boleh berulang.'),
  })
  .strict();
export type TestimonialRequest = z.output<typeof testimonialRequestSchema>;

export const testimonialPublishSchema = z
  .object({ translation: clearable(paragraph(900)).transform((text) => text ?? null) })
  .strict();

/** Why something was taken off the site. Only colonyhub reads it. */
export const withdrawSchema = z.object({ reason: requiredLine(300) }).strict();

export type PublicTestimonial = {
  id: string;
  /** The language the client wrote in. */
  locale: Language;
  quote: string;
  /** In the other language, and only when the reader needs it. */
  translation: string | null;
  personName: string;
  personRole: string | null;
};

/* ---------------------------------------------------------------- refusals */

export const SHOWCASE_MESSAGES = {
  project_not_found: 'Proyek ini tidak ada. Pilih yang lain.',
  report_exists: 'Proyek ini sudah punya laporan untuk bulan itu. Buka laporan yang sudah ada.',
  report_project_fixed: 'Proyek sebuah laporan tidak bisa diganti. Buat laporan baru untuk proyek lain.',
  report_incomplete: 'Lengkapi hasil, penyebab, langkah berikutnya, dan sumber setiap angka sebelum laporan dibagikan.',
  report_shared: 'Laporan ini sudah dibagikan. Ubah isinya dulu bila perlu versi baru, atau buat tautan baru.',
  report_not_shared: 'Laporan ini sudah diubah sejak dibagikan. Bagikan lagi untuk membuat tautan.',
  report_not_draft: 'Laporan yang sudah dibagikan tidak bisa dihapus. Hanya draft yang bisa.',
  portfolio_exists: 'Proyek ini sudah punya halaman portofolio. Buka yang sudah ada.',
  portfolio_not_client: 'Karya sendiri tidak perlu izin klien. Isi catatan izinnya, lalu terbitkan.',
  portfolio_incomplete: 'Lengkapi dulu bagian yang ditandai.',
  locale_incomplete: 'Isi semua teks dalam bahasa Inggris dan Indonesia.',
  outcome_source_missing: 'Setiap hasil harus punya sumber.',
  image_missing: 'Ada gambar yang belum diunggah.',
  image_unavailable: 'Gambar ini tidak bisa dipakai. Unggah ulang gambarnya.',
  permission_missing: 'Belum bisa diterbitkan: belum ada persetujuan klien atau catatan izin untuk isi ini.',
  permission_waiting: 'Klien masih bisa menjawab tautan izinnya. Tunggu jawabannya, atau cabut tautannya dulu.',
  permission_given: 'Klien sudah mengizinkan isi ini.',
  portfolio_not_waiting: 'Isi portofolio ini sudah berubah atau sudah dijawab. Minta izin lagi untuk membuat tautan.',
  client_name_shown: 'Klien tidak ingin namanya tampil, tetapi nama itu masih ada di alamat atau teks. Hapus dulu, lalu minta izin lagi.',
  slug_taken: 'Alamat ini sudah dipakai karya lain.',
  slug_locked: 'Alamat halaman yang pernah terbit tidak bisa diganti.',
  already_published: 'Isi ini sudah terbit.',
  not_published: 'Karya ini sedang tidak terbit.',
  portfolio_not_editable: 'Data karya ini dibuat sebelum ada editor portofolio, jadi tidak bisa dibuka di sini.',
  testimonial_not_waiting: 'Testimoni ini sudah dijawab atau ditarik. Minta testimoni baru bila perlu.',
  testimonial_not_received: 'Belum ada kutipan yang disetujui klien untuk diterbitkan.',
  testimonial_withdrawn: 'Testimoni ini sudah ditarik.',
} as const;
export type ShowcaseRefusalCode = keyof typeof SHOWCASE_MESSAGES;
