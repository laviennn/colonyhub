import { z } from 'zod';
import { normalizeWhatsappNumber } from '../public-site-settings';
import {
  LEAD_SOURCES,
  UNIT_SLUGS,
  httpsUrlSchema,
  isoDateSchema,
  type IsoDate,
  type LeadSource,
  type UnitSlug,
} from './common';
import { rupiahSchema } from './money';

export const CLIENT_KINDS = ['perusahaan', 'perorangan'] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];

export const CLIENT_STAGES = ['prospek', 'klien', 'arsip'] as const;
export type ClientStage = (typeof CLIENT_STAGES)[number];

/** The language a client reads. The site and the documents exist in these two. */
export const CLIENT_LOCALES = ['id', 'en'] as const;
export type ClientLocale = (typeof CLIENT_LOCALES)[number];

/** In the order a lead goes through them. */
export const OPEN_LEAD_STAGES = ['baru', 'dihubungi', 'konsultasi', 'proposal'] as const;
export type OpenLeadStage = (typeof OPEN_LEAD_STAGES)[number];

export const LEAD_STAGES = [...OPEN_LEAD_STAGES, 'menang', 'kalah'] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export const LEAD_CHANNELS = ['whatsapp', 'email', 'telepon', 'pertemuan', 'lainnya'] as const;
export type LeadChannel = (typeof LEAD_CHANNELS)[number];

export const RENEWAL_KINDS = ['domain', 'hosting', 'lisensi', 'kontrak', 'lainnya'] as const;
export type RenewalKind = (typeof RENEWAL_KINDS)[number];

export const RENEWAL_PAYERS = ['klien', 'colonyhub'] as const;
export type RenewalPayer = (typeof RENEWAL_PAYERS)[number];

export const RENEWAL_STATUSES = ['aktif', 'dihentikan'] as const;
export type RenewalStatus = (typeof RENEWAL_STATUSES)[number];

/* ------------------------------------------------------------------ rules */

export function isClosedLeadStage(stage: LeadStage): stage is 'menang' | 'kalah' {
  return stage === 'menang' || stage === 'kalah';
}

/** Staying in the same stage is not a move. A closed lead only reopens to `dihubungi`. */
export function canMoveLead(from: LeadStage, to: LeadStage): boolean {
  return isClosedLeadStage(from) ? to === 'dihubungi' : from !== to;
}

export type FollowUpState = 'terlambat' | 'hari_ini' | 'mendatang' | 'tanpa_tanggal';

export function followUpState(nextActionOn: IsoDate | null, today: IsoDate): FollowUpState {
  if (!nextActionOn) return 'tanpa_tanggal';
  if (nextActionOn === today) return 'hari_ini';
  return nextActionOn < today ? 'terlambat' : 'mendatang';
}

/* ---------------------------------------------------------------- contact */

const emailSchema = z.string().trim().toLowerCase().max(254).email();

function parseEmail(input: string): string | null {
  return emailSchema.safeParse(input).data ?? null;
}

/** Dates, prices and IP addresses consist of the same characters as a phone number. */
const OTHER_NUMBERS = [
  /^\d{1,2}[\s.-]\d{1,2}[\s.-](19|20)\d{2}$/, // 08-01-2027
  /^[1-9]\d{0,2}(\.\d{3})+$/, // 25.000.000
  /^[1-9]\d{0,2}(\.(0|[1-9]\d{0,2})){3}$/, // 192.168.1.1
];

/**
 * Without a + only Indonesian numbers are read (0812, 62812 or 812): the country of any other number
 * would be a guess, and a wrong guess sends a message to a stranger.
 */
function parseWhatsapp(input: string): string | null {
  const typed = input
    // WhatsApp copies numbers with invisible direction marks and non-breaking hyphens.
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[\u2010-\u2015]/g, '-')
    .trim()
    .replace(/^00/, '+');
  const digits = typed.replace(/\D/g, '');

  let number = typed;
  if (!/^\(?\+/.test(typed)) {
    if (OTHER_NUMBERS.some((pattern) => pattern.test(typed))) return null;
    // Letters and other signs are still in `typed`, so the check below refuses them.
    if (/^8[1-9]\d{7,11}$/.test(digits)) number = `62${typed}`;
    else if (!/^(0|62)/.test(digits)) return null;
  }
  number = number
    // "+44 (0)20" and "62 0812": that 0 is only dialled inside the country itself.
    .replace(/^(\(?\+\d{1,3}\)?[\s.-]*)\(0\)/, '$1')
    .replace(/^(\(?\+?62\)?[\s.-]*)\(?0\)?/, '$1');
  try {
    return normalizeWhatsappNumber(number);
  } catch {
    return null;
  }
}

/** Reads one email address or one WhatsApp number, in the form duplicates are searched by. */
export function parseContact(input: string): { email: string } | { whatsappDigits: string } | null {
  const email = parseEmail(input);
  if (email) return { email };
  const whatsappDigits = parseWhatsapp(input);
  return whatsappDigits ? { whatsappDigits } : null;
}

/* ---------------------------------------------------------------- schemas */

const CONTROL_CHARACTERS = /[\u0000-\u0009\u000b-\u001f\u007f]/;

function storable(max: number) {
  return z
    .string()
    .max(max, `Paling panjang ${max.toLocaleString('id-ID')} karakter.`)
    .refine((text) => !CONTROL_CHARACTERS.test(text), 'Teks memuat karakter yang tidak bisa disimpan.');
}

/** One line of text: line breaks and repeated spaces become one space. */
function line(max: number) {
  return z
    .string()
    .transform((text) => text.replace(/\s+/g, ' ').trim())
    .pipe(storable(max));
}

function paragraph(max: number) {
  return z
    .string()
    .transform((text) => text.replace(/\r\n?/g, '\n').replaceAll('\t', ' ').trim())
    .pipe(storable(max));
}

const REQUIRED = 'Wajib diisi.';
const requiredLine = (max: number) => line(max).refine((text) => text !== '', REQUIRED);
const requiredParagraph = (max: number) => paragraph(max).refine((text) => text !== '', REQUIRED);

/** An emptied field arrives as '' and is stored as null. Left out means: keep what is stored. */
function clearable<T extends z.ZodType<string, z.ZodTypeDef, string>>(schema: T) {
  return z
    .string()
    .nullable()
    .transform((text) => text?.trim() || null)
    .pipe(schema.nullable())
    .optional();
}

function parsedWith(parse: (input: string) => string | null, message: string) {
  return z.string().transform((input, context) => {
    const value = parse(input);
    if (value !== null) return value;
    context.addIssue({ code: z.ZodIssueCode.custom, message });
    return z.NEVER;
  });
}

const idSchema = z.string().uuid('Data yang dipilih tidak valid.');

const unitsSchema = z
  .array(z.enum(UNIT_SLUGS))
  .refine((units) => new Set(units).size === units.length, 'Unit tidak boleh berulang.');

const NEED_MAX = 200;

/*
 * Every schema is strict: a field it does not know is refused instead of dropped, so nobody believes
 * that something was saved when it was not. None of them fills in a default, because the same schemas
 * serve updates, where a missing field keeps the stored value.
 */

export type QuickLeadInput = {
  clientId?: string;
  clientName: string;
  /** What was typed; `parseContact` can read it. */
  contact: string;
  source: LeadSource;
  sourceDetail?: string;
  /** Empty when the client does not know yet. */
  units: UnitSlug[];
  /** Fits in the title of a lead. */
  need: string;
  nextActionOn: IsoDate;
};

export const quickLeadSchema = z
  .object({
    clientId: idSchema.optional(),
    clientName: requiredLine(160),
    contact: z
      .string()
      .trim()
      .max(254, 'Paling panjang 254 karakter.')
      .refine(
        (text) => parseContact(text) !== null,
        'Isi satu alamat email atau satu nomor WhatsApp. Nomor luar negeri diawali tanda +.',
      ),
    source: z.enum(LEAD_SOURCES),
    sourceDetail: line(200)
      .transform((text) => text || undefined)
      .optional(),
    units: unitsSchema,
    need: requiredLine(NEED_MAX),
    nextActionOn: isoDateSchema,
  })
  .strict() satisfies z.ZodType<QuickLeadInput>;

export const clientInputSchema = z
  .object({
    name: requiredLine(160),
    kind: z.enum(CLIENT_KINDS),
    stage: z.enum(CLIENT_STAGES).optional(),
    locale: z.enum(CLIENT_LOCALES).optional(),
    industry: clearable(line(100)),
    website: clearable(httpsUrlSchema),
    billingName: clearable(line(160)),
    billingAddress: clearable(paragraph(500)),
    taxId: clearable(line(40)),
    firstSource: z.enum(LEAD_SOURCES),
    firstSourceDetail: clearable(line(200)),
    ownerId: clearable(idSchema),
    notes: clearable(paragraph(5000)),
  })
  .strict();
export type ClientInput = z.output<typeof clientInputSchema>;

export const contactInputSchema = z
  .object({
    name: requiredLine(160),
    roleTitle: clearable(line(100)),
    email: clearable(parsedWith(parseEmail, 'Alamat email tidak valid.')),
    /**
     * Takes a number as people type it and gives international digits. Put a stored number in a form
     * with `formatWhatsappDisplay`: without its + a foreign one is refused or read as Indonesian.
     */
    whatsappDigits: clearable(
      parsedWith(parseWhatsapp, 'Nomor WhatsApp tidak valid. Nomor luar negeri diawali tanda +.'),
    ),
    isPrimary: z.boolean().optional(),
    isBilling: z.boolean().optional(),
  })
  .strict();
export type ContactInput = z.output<typeof contactInputSchema>;

export const leadPatchSchema = z
  .object({
    title: requiredLine(NEED_MAX).optional(),
    source: z.enum(LEAD_SOURCES).optional(),
    sourceDetail: clearable(line(200)),
    units: unitsSchema.optional(),
    stage: z.enum(LEAD_STAGES).optional(),
    receivedOn: isoDateSchema.optional(),
    nextAction: clearable(line(200)),
    nextActionOn: clearable(isoDateSchema),
    ownerId: clearable(idSchema),
    lostReason: requiredLine(500).optional(),
  })
  .strict()
  .superRefine((patch, context) => {
    if (Object.values(patch).every((value) => value === undefined)) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'Belum ada yang diubah.' });
    }
    if (patch.stage === 'kalah' && patch.lostReason === undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lostReason'],
        message: 'Tulis alasan prospek ini kalah.',
      });
    }
  });
export type LeadPatch = z.output<typeof leadPatchSchema>;

export const leadActivitySchema = z
  .object({
    happenedOn: isoDateSchema,
    channel: z.enum(LEAD_CHANNELS),
    summary: requiredParagraph(2000),
  })
  .strict();
export type LeadActivityInput = z.output<typeof leadActivitySchema>;

export const renewalInputSchema = z
  .object({
    /** Null means it belongs to colonyhub itself, so it must be said, not left out. */
    clientId: idSchema.nullable(),
    kind: z.enum(RENEWAL_KINDS),
    name: requiredLine(160),
    vendor: clearable(line(100)),
    expiresOn: isoDateSchema,
    /** Follows the permissions of `clients`, not of Finance. */
    cost: rupiahSchema.nullable().optional(),
    payer: z.enum(RENEWAL_PAYERS),
    autoRenew: z.boolean().optional(),
    /** How many days before `expiresOn` to remind. */
    remindDays: z
      .array(z.number().int().min(1).max(365))
      .min(1)
      .max(10)
      .refine((days) => new Set(days).size === days.length, 'Hari pengingat tidak boleh berulang.')
      .optional(),
    status: z.enum(RENEWAL_STATUSES).optional(),
  })
  .strict();
export type RenewalInput = z.output<typeof renewalInputSchema>;

/** Who holds access to what. Passwords live in the password manager, so there is no field for one. */
export const accessRecordInputSchema = z
  .object({
    clientId: idSchema,
    serviceName: requiredLine(100),
    accountHint: clearable(line(200)),
    holderName: requiredLine(160),
    /** Where to find it in the password manager, for example the name of the entry. */
    vaultReference: clearable(line(200)),
    grantedOn: isoDateSchema,
  })
  .strict();
export type AccessRecordInput = z.output<typeof accessRecordInputSchema>;
