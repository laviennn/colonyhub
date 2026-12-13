/**
 * Public site settings (implementation plan 05, phase 01): the contract between the Colony Command
 * Center and the public site for editable SEO, CTA, contact and social values.
 *
 * - Approved values in code are the defaults. Stored overrides only hold what an editor changed.
 * - A patch uses `null` to remove an override; a field absent from a patch keeps its stored value.
 * - Origin, slugs, canonical, hreflang, robots, sitemap and JSON-LD types stay system-built (SEO.md).
 */
import { z } from 'zod';
import { getDictionary } from './dictionaries';
import {
  CONTACT_EMAIL,
  CONTACT_INSTAGRAM_URL,
  CONTACT_WHATSAPP_DIGITS,
  LOCALES,
  localePath,
  type Locale,
} from './locales';
import { getPublicPagesContent } from './pages-content';
import { SERVICE_DETAILS } from './service-details';

/* ------------------------------------------------------------------ registries */

export const PUBLIC_PAGE_DEFS = [
  { key: 'home', path: '/', label: 'Homepage' },
  { key: 'services', path: '/services', label: 'Services' },
  { key: 'service-strategy', path: '/services/strategy', label: 'Strategy Unit' },
  { key: 'service-creative', path: '/services/creative', label: 'Creative Unit' },
  { key: 'service-web-development', path: '/services/web-development', label: 'Build Unit' },
  { key: 'service-growth', path: '/services/growth', label: 'Growth Unit' },
  { key: 'service-social', path: '/services/social', label: 'Social Unit' },
  { key: 'service-data-analytics', path: '/services/data-analytics', label: 'Data Unit' },
  { key: 'approach', path: '/approach', label: 'Approach' },
  { key: 'about', path: '/about', label: 'About' },
  { key: 'insights', path: '/insights', label: 'Insights' },
  { key: 'contact', path: '/contact', label: 'Contact' },
  { key: 'privacy', path: '/privacy', label: 'Privacy' },
] as const;

export type PublicPageKey = (typeof PUBLIC_PAGE_DEFS)[number]['key'];
export const PUBLIC_PAGE_KEYS = PUBLIC_PAGE_DEFS.map((p) => p.key) as readonly PublicPageKey[];

export function servicePageKey(slug: string): PublicPageKey | undefined {
  const key = `service-${slug}`;
  return (PUBLIC_PAGE_KEYS as readonly string[]).includes(key) ? (key as PublicPageKey) : undefined;
}

export const CTA_DESTINATIONS = ['contact', 'whatsapp', 'email'] as const;
export type CtaDestination = (typeof CTA_DESTINATIONS)[number];

type CtaSlotDef = {
  key: string;
  label: string;
  where: string;
  allowed: readonly CtaDestination[];
  defaultDestination: CtaDestination;
  defaultLabel: (locale: Locale) => string;
};

/**
 * CTA slots follow the placements that already exist on the site. Service- and package-context
 * CTAs (`/contact?service=…`, `?package=…`) and the contact-page channel buttons keep their own
 * contextual copy; they only follow the global WhatsApp number and email.
 */
export const CTA_SLOT_DEFS = [
  {
    key: 'header',
    label: 'Header button',
    where: 'Site header, every page',
    allowed: CTA_DESTINATIONS,
    defaultDestination: 'contact',
    defaultLabel: (l) => getDictionary(l).cta.short,
  },
  {
    key: 'hero_card',
    label: 'Hero consultation card',
    where: 'Homepage hero panel',
    allowed: CTA_DESTINATIONS,
    defaultDestination: 'contact',
    defaultLabel: (l) => getDictionary(l).hero.card.cta,
  },
  {
    key: 'home_bottom',
    label: 'Homepage closing CTA',
    where: 'Homepage, last section',
    allowed: CTA_DESTINATIONS,
    defaultDestination: 'contact',
    defaultLabel: (l) => getDictionary(l).cta.long,
  },
  {
    key: 'services_bottom',
    label: 'Services closing CTA',
    where: 'Services overview, last section',
    allowed: CTA_DESTINATIONS,
    defaultDestination: 'contact',
    defaultLabel: (l) => getPublicPagesContent(l).servicesPage.ctaButton,
  },
  {
    key: 'approach_bottom',
    label: 'Approach closing CTA',
    where: 'Approach page, last section',
    allowed: CTA_DESTINATIONS,
    defaultDestination: 'contact',
    defaultLabel: (l) => getPublicPagesContent(l).approachPage.ctaButton,
  },
  {
    key: 'about_bottom',
    label: 'About closing CTA',
    where: 'About page, last section',
    allowed: CTA_DESTINATIONS,
    defaultDestination: 'contact',
    defaultLabel: (l) => getPublicPagesContent(l).aboutPage.ctaButton,
  },
  {
    key: 'article_bottom',
    label: 'Article closing CTA',
    where: 'Every Insights article, last section',
    allowed: CTA_DESTINATIONS,
    defaultDestination: 'contact',
    defaultLabel: (l) => getPublicPagesContent(l).articlePage.ctaButton,
  },
  {
    key: 'floating_chat',
    label: 'Floating chat (mobile)',
    where: 'Mobile, between hero and footer',
    allowed: ['whatsapp'],
    defaultDestination: 'whatsapp',
    defaultLabel: (l) => getDictionary(l).chat.label,
  },
  {
    key: 'footer_whatsapp',
    label: 'Footer WhatsApp link',
    where: 'Site footer, every page',
    allowed: ['whatsapp'],
    defaultDestination: 'whatsapp',
    defaultLabel: () => 'WhatsApp',
  },
] as const satisfies readonly CtaSlotDef[];

export type CtaSlotKey = (typeof CTA_SLOT_DEFS)[number]['key'];
export const CTA_SLOT_KEYS = CTA_SLOT_DEFS.map((s) => s.key) as readonly CtaSlotKey[];

function getSlotDef(slot: CtaSlotKey): CtaSlotDef {
  return CTA_SLOT_DEFS.find((s) => s.key === slot)!;
}

/**
 * Social platforms are a typed registry: adding a platform is a code change here (and an approved
 * decision), never free-form input. Hosts must match exactly; URLs are stored in canonical form.
 */
export const SOCIAL_PLATFORM_DEFS = {
  instagram: {
    label: 'Instagram',
    hosts: ['instagram.com', 'www.instagram.com'],
    canonicalHost: 'instagram.com',
    profilePath: /^\/([A-Za-z0-9._]{1,30})\/?$/,
    defaultUrl: CONTACT_INSTAGRAM_URL,
  },
} as const;

export type SocialPlatform = keyof typeof SOCIAL_PLATFORM_DEFS;
export const SOCIAL_PLATFORMS = Object.keys(SOCIAL_PLATFORM_DEFS) as SocialPlatform[];

/* ------------------------------------------------------------------ limits + normalizers */

export const SETTINGS_LIMITS = {
  title: 120,
  description: 320,
  label: 80,
  message: 1000,
  email: 254,
  editorialTitle: 60,
  editorialDescription: 160,
} as const;

// C0 controls and DEL; line breaks are allowed only where `multiline` is set.
const CONTROL_SINGLE_LINE = /[\u0000-\u001F\u007F]/;
const CONTROL_MULTILINE = /[\u0000-\u0009\u000B-\u001F\u007F]/;

function plainText(max: number, options?: { multiline?: boolean }) {
  const re = options?.multiline ? CONTROL_MULTILINE : CONTROL_SINGLE_LINE;
  return z
    .string()
    .transform((s) => s.replace(/\r\n/g, '\n').trim())
    .refine((s) => s.length > 0, { message: 'Must not be empty. Use reset to go back to the default.' })
    .refine((s) => s.length <= max, { message: `Must be ${max} characters or fewer.` })
    .refine((s) => !re.test(s), { message: 'Control characters are not allowed.' });
}

export function normalizeWhatsappNumber(input: string): string {
  const raw = input.trim();
  if (!/^[+\d\s().-]+$/.test(raw)) {
    throw new Error('Use digits only, with an optional leading +, spaces, dashes or brackets. Extensions are not allowed.');
  }
  let digits = raw.replace(/\D/g, '');
  // Local Indonesian format (0812…) becomes international (62812…): colonyhub serves Indonesia first.
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  if (digits.length < 8 || digits.length > 15) {
    throw new Error('A WhatsApp number has 8 to 15 digits including the country code.');
  }
  return digits;
}

export function formatWhatsappDisplay(digits: string): string {
  if (digits.startsWith('62')) {
    const rest = digits.slice(2);
    const parts = [rest.slice(0, 3), rest.slice(3, 7), rest.slice(7)].filter(Boolean);
    return `+62 ${parts.join('-')}`;
  }
  return `+${digits}`;
}

export function normalizeSocialUrl(platform: SocialPlatform, input: string): string {
  const def = SOCIAL_PLATFORM_DEFS[platform];
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error(`Enter a full ${def.label} profile URL.`);
  }
  if (url.protocol !== 'https:') throw new Error('Profile URLs must use https.');
  if (!(def.hosts as readonly string[]).includes(url.hostname)) {
    throw new Error(`Only ${def.hosts.join(' or ')} profile URLs are allowed.`);
  }
  if (url.username || url.password) throw new Error('Profile URLs must not contain credentials.');
  if (url.port) throw new Error('Profile URLs must not use a custom port.');
  if (url.search || input.includes('?')) throw new Error('Remove the query string from the profile URL.');
  if (url.hash || input.includes('#')) throw new Error('Remove the fragment from the profile URL.');
  const match = def.profilePath.exec(url.pathname);
  if (!match) throw new Error(`Use a ${def.label} profile URL such as https://${def.canonicalHost}/yourname.`);
  return `https://${def.canonicalHost}/${match[1]}`;
}

function socialHandle(platform: SocialPlatform, url: string): string {
  const match = SOCIAL_PLATFORM_DEFS[platform].profilePath.exec(new URL(url).pathname);
  return match ? `@${match[1]}` : url;
}

const whatsappSchema = z.string().transform((value, ctx) => {
  try {
    return normalizeWhatsappNumber(value);
  } catch (err) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: (err as Error).message });
    return z.NEVER;
  }
});

const emailSchema = z
  .string()
  .refine((s) => !CONTROL_SINGLE_LINE.test(s), { message: 'Control characters are not allowed.' })
  .transform((s) => s.trim().toLowerCase())
  .pipe(z.string().max(SETTINGS_LIMITS.email).email('Enter a valid email address.'));

function socialUrlSchema(platform: SocialPlatform) {
  return z.string().transform((value, ctx) => {
    try {
      return normalizeSocialUrl(platform, value);
    } catch (err) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: (err as Error).message });
      return z.NEVER;
    }
  });
}

/* ------------------------------------------------------------------ schemas */

type FieldBuilder = (nullable: boolean) => z.ZodTypeAny;

function field(schema: z.ZodTypeAny): FieldBuilder {
  return (nullable) => (nullable ? schema.nullable().optional() : schema.optional());
}

function strictObject(shape: Record<string, z.ZodTypeAny>) {
  return z.object(shape).strict();
}

function buildSchemas(nullable: boolean) {
  const f = (b: FieldBuilder) => b(nullable);

  const pageSeo = strictObject({
    title: f(field(plainText(SETTINGS_LIMITS.title))),
    description: f(field(plainText(SETTINGS_LIMITS.description))),
    ogTitle: f(field(plainText(SETTINGS_LIMITS.title))),
    ogDescription: f(field(plainText(SETTINGS_LIMITS.description))),
  });
  const localeSeo = strictObject(
    Object.fromEntries(PUBLIC_PAGE_KEYS.map((k) => [k, pageSeo.optional()])),
  );
  const seo = strictObject(Object.fromEntries(LOCALES.map((l) => [l, localeSeo.optional()])));

  const ctaLocale = strictObject({
    label: f(field(plainText(SETTINGS_LIMITS.label))),
    message: f(field(plainText(SETTINGS_LIMITS.message, { multiline: true }))),
  });
  const cta = strictObject(
    Object.fromEntries(
      CTA_SLOT_DEFS.map((slot) => {
        const destination = z.enum(slot.allowed as unknown as [CtaDestination, ...CtaDestination[]]);
        return [
          slot.key,
          strictObject({
            destination: nullable ? destination.nullable().optional() : destination.optional(),
            ...Object.fromEntries(LOCALES.map((l) => [l, ctaLocale.optional()])),
          }).optional(),
        ];
      }),
    ),
  );

  const contact = strictObject({
    whatsapp: f(field(whatsappSchema)),
    email: f(field(emailSchema)),
  });

  const social = strictObject(
    Object.fromEntries(
      SOCIAL_PLATFORMS.map((p) => [
        p,
        strictObject({
          enabled: f(field(z.boolean())),
          url: f(field(socialUrlSchema(p))),
        }).optional(),
      ]),
    ),
  );

  return strictObject({
    contact: contact.optional(),
    social: social.optional(),
    seo: seo.optional(),
    cta: cta.optional(),
  });
}

/** Stored overrides: only edited values, never `null`. */
export const publicSettingsOverridesSchema = buildSchemas(false);
/** Draft patch from the Command Center: `null` removes an override. */
export const publicSettingsPatchSchema = buildSchemas(true);

type SeoFieldName = 'title' | 'description' | 'ogTitle' | 'ogDescription';
type PageSeoOverride = Partial<Record<SeoFieldName, string>>;
type CtaLocaleOverride = { label?: string; message?: string };
type CtaOverride = { destination?: CtaDestination } & Partial<Record<Locale, CtaLocaleOverride>>;

export type PublicSettingsOverrides = {
  contact?: { whatsapp?: string; email?: string };
  social?: Partial<Record<SocialPlatform, { enabled?: boolean; url?: string }>>;
  seo?: Partial<Record<Locale, Partial<Record<PublicPageKey, PageSeoOverride>>>>;
  cta?: Partial<Record<CtaSlotKey, CtaOverride>>;
};

type Nullable<T> = { [K in keyof T]?: T[K] extends object ? Nullable<T[K]> : T[K] | null };
export type PublicSettingsPatch = Nullable<PublicSettingsOverrides>;

/* ------------------------------------------------------------------ resolution */

export type ResolvedPageSeo = {
  title: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
};

export type ResolvedCta = {
  destination: CtaDestination;
  allowed: readonly CtaDestination[];
  locales: Record<Locale, { label: string; message: string }>;
};

export type ResolvedPublicSettings = {
  contact: {
    whatsappDigits: string;
    whatsappE164: string;
    whatsappDisplay: string;
    email: string;
  };
  social: Record<SocialPlatform, { enabled: boolean; url: string; handle: string }>;
  /** Organization.sameAs and llms.txt profile list: enabled profiles only. */
  sameAs: string[];
  seo: Record<Locale, Record<PublicPageKey, ResolvedPageSeo>>;
  cta: Record<CtaSlotKey, ResolvedCta>;
};

function defaultPageSeo(locale: Locale, key: PublicPageKey): { title: string; description: string } {
  const pages = getPublicPagesContent(locale);
  switch (key) {
    case 'home': {
      const dict = getDictionary(locale);
      return { title: dict.seo.homeTitle, description: dict.seo.homeDescription };
    }
    case 'services':
      return { title: pages.servicesPage.seoTitle, description: pages.servicesPage.seoDescription };
    case 'approach':
      return { title: pages.approachPage.seoTitle, description: pages.approachPage.seoDescription };
    case 'about':
      return { title: pages.aboutPage.seoTitle, description: pages.aboutPage.seoDescription };
    case 'insights':
      return { title: pages.insightsPage.seoTitle, description: pages.insightsPage.seoDescription };
    case 'contact':
      return { title: pages.contactPage.seoTitle, description: pages.contactPage.seoDescription };
    case 'privacy':
      return { title: pages.privacyPage.seoTitle, description: pages.privacyPage.seoDescription };
    default: {
      const slug = key.replace(/^service-/, '');
      const detail = SERVICE_DETAILS.find((d) => d.slug === slug)!;
      return { title: detail.seoTitle[locale], description: detail.seoDescription[locale] };
    }
  }
}

/** Replaces `{email}`, `{whatsapp}` and `{instagram}` in copy with the effective contact values. */
export function fillContactTokens(
  text: string,
  settings: Pick<ResolvedPublicSettings, 'contact' | 'social'>,
): string {
  return text
    .replace(/\{email\}/g, settings.contact.email)
    .replace(/\{whatsapp\}/g, settings.contact.whatsappDisplay)
    .replace(/\{instagram\}/g, settings.social.instagram.handle);
}

export function resolvePublicSettings(overrides: PublicSettingsOverrides | null | undefined): ResolvedPublicSettings {
  const o = overrides ?? {};

  const whatsappDigits = o.contact?.whatsapp ?? CONTACT_WHATSAPP_DIGITS;
  const contact = {
    whatsappDigits,
    whatsappE164: `+${whatsappDigits}`,
    whatsappDisplay: formatWhatsappDisplay(whatsappDigits),
    email: o.contact?.email ?? CONTACT_EMAIL,
  };

  const social = Object.fromEntries(
    SOCIAL_PLATFORMS.map((p) => {
      const url = o.social?.[p]?.url ?? SOCIAL_PLATFORM_DEFS[p].defaultUrl;
      return [p, { enabled: o.social?.[p]?.enabled ?? true, url, handle: socialHandle(p, url) }];
    }),
  ) as ResolvedPublicSettings['social'];

  const tokens = { contact, social };

  const seo = Object.fromEntries(
    LOCALES.map((locale) => [
      locale,
      Object.fromEntries(
        PUBLIC_PAGE_KEYS.map((key) => {
          const base = defaultPageSeo(locale, key);
          const ov = o.seo?.[locale]?.[key] ?? {};
          const title = fillContactTokens(ov.title ?? base.title, tokens);
          const description = fillContactTokens(ov.description ?? base.description, tokens);
          return [
            key,
            {
              title,
              description,
              ogTitle: fillContactTokens(ov.ogTitle ?? title, tokens),
              ogDescription: fillContactTokens(ov.ogDescription ?? description, tokens),
            },
          ];
        }),
      ),
    ]),
  ) as ResolvedPublicSettings['seo'];

  const cta = Object.fromEntries(
    CTA_SLOT_DEFS.map((slot) => {
      const ov = o.cta?.[slot.key];
      const destination = ov?.destination && (slot.allowed as readonly string[]).includes(ov.destination)
        ? ov.destination
        : slot.defaultDestination;
      return [
        slot.key,
        {
          destination,
          allowed: slot.allowed,
          locales: Object.fromEntries(
            LOCALES.map((locale) => [
              locale,
              {
                label: ov?.[locale]?.label ?? slot.defaultLabel(locale),
                message: ov?.[locale]?.message ?? getDictionary(locale).chat.defaultMessage,
              },
            ]),
          ),
        },
      ];
    }),
  ) as unknown as ResolvedPublicSettings['cta'];

  return {
    contact,
    social,
    sameAs: SOCIAL_PLATFORMS.filter((p) => social[p].enabled).map((p) => social[p].url),
    seo,
    cta,
  };
}

export const DEFAULT_PUBLIC_SETTINGS: ResolvedPublicSettings = resolvePublicSettings({});

/* ------------------------------------------------------------------ hrefs */

export function buildWhatsappHref(digits: string, message?: string): string {
  return message ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : `https://wa.me/${digits}`;
}

export function buildMailtoHref(email: string, body?: string, subject?: string): string {
  const params = new URLSearchParams();
  if (subject) params.set('subject', subject);
  if (body) params.set('body', body);
  // URLSearchParams encodes spaces as "+", which mail clients show literally: use %20.
  const query = params.toString().replace(/\+/g, '%20');
  return query ? `mailto:${email}?${query}` : `mailto:${email}`;
}

export function resolveCtaHref(settings: ResolvedPublicSettings, slot: CtaSlotKey, locale: Locale): string {
  const cta = settings.cta[slot];
  const message = cta.locales[locale].message;
  switch (cta.destination) {
    case 'whatsapp':
      return buildWhatsappHref(settings.contact.whatsappDigits, message);
    case 'email':
      return buildMailtoHref(settings.contact.email, message);
    default:
      return localePath(locale, '/contact');
  }
}

export function isExternalCtaHref(href: string): boolean {
  return href.startsWith('https://') || href.startsWith('mailto:');
}

/* ------------------------------------------------------------------ patching */

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function mergePatch(target: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...target };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null) {
      delete out[key];
    } else if (isPlainObject(value)) {
      const merged = mergePatch(isPlainObject(out[key]) ? (out[key] as Record<string, unknown>) : {}, value);
      if (Object.keys(merged).length === 0) delete out[key];
      else out[key] = merged;
    } else {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Applies a validated patch to stored overrides. `null` deletes, absent keys are kept, and empty
 * branches are pruned so a reset returns exactly to the default.
 */
export function applySettingsPatch(
  overrides: PublicSettingsOverrides,
  patch: PublicSettingsPatch,
): PublicSettingsOverrides {
  const merged = mergePatch(overrides as Record<string, unknown>, patch as Record<string, unknown>);
  return publicSettingsOverridesSchema.parse(merged) as PublicSettingsOverrides;
}

/** Parses stored JSON defensively: invalid or legacy values fall back to no overrides. */
export function parseStoredOverrides(value: unknown): PublicSettingsOverrides {
  const parsed = publicSettingsOverridesSchema.safeParse(value ?? {});
  return parsed.success ? (parsed.data as PublicSettingsOverrides) : {};
}

/* ------------------------------------------------------------------ editorial review */

export type SettingsWarning = { field: string; message: string };

export function getSettingsWarnings(settings: ResolvedPublicSettings): SettingsWarning[] {
  const warnings: SettingsWarning[] = [];
  for (const locale of LOCALES) {
    for (const key of PUBLIC_PAGE_KEYS) {
      const s = settings.seo[locale][key];
      if (s.title.length > SETTINGS_LIMITS.editorialTitle) {
        warnings.push({
          field: `seo.${locale}.${key}.title`,
          message: `Title is ${s.title.length} characters; the guideline is ${SETTINGS_LIMITS.editorialTitle} or fewer so it is not cut off in search results.`,
        });
      }
      if (s.description.length > SETTINGS_LIMITS.editorialDescription) {
        warnings.push({
          field: `seo.${locale}.${key}.description`,
          message: `Description is ${s.description.length} characters; search results usually show about ${SETTINGS_LIMITS.editorialDescription}.`,
        });
      }
    }
  }
  return warnings;
}

export type SettingsDiffEntry = { field: string; before: string; after: string };

function flattenForDiff(settings: ResolvedPublicSettings): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(settings.contact)) flat[`contact.${k}`] = v;
  for (const p of SOCIAL_PLATFORMS) {
    flat[`social.${p}.enabled`] = String(settings.social[p].enabled);
    flat[`social.${p}.url`] = settings.social[p].url;
  }
  for (const locale of LOCALES) {
    for (const key of PUBLIC_PAGE_KEYS) {
      for (const [f, v] of Object.entries(settings.seo[locale][key])) flat[`seo.${locale}.${key}.${f}`] = v;
    }
  }
  for (const slot of CTA_SLOT_KEYS) {
    flat[`cta.${slot}.destination`] = settings.cta[slot].destination;
    for (const locale of LOCALES) {
      flat[`cta.${slot}.label.${locale}`] = settings.cta[slot].locales[locale].label;
      flat[`cta.${slot}.message.${locale}`] = settings.cta[slot].locales[locale].message;
      flat[`cta.${slot}.href.${locale}`] = resolveCtaHref(settings, slot, locale);
    }
  }
  return flat;
}

/** Effective before/after values, including every resulting CTA href, for the publish review. */
export function diffResolvedSettings(before: ResolvedPublicSettings, after: ResolvedPublicSettings): SettingsDiffEntry[] {
  const a = flattenForDiff(before);
  const b = flattenForDiff(after);
  return Object.keys(b)
    .filter((k) => a[k] !== b[k])
    .map((k) => ({ field: k, before: a[k] ?? '', after: b[k] ?? '' }));
}

/** Locale-relative paths whose HTML depends on these settings (for on-demand revalidation). */
export function publicSettingsPaths(): string[] {
  return LOCALES.flatMap((locale) => PUBLIC_PAGE_DEFS.map((p) => localePath(locale, p.path)));
}

export function getCtaSlotDef(slot: CtaSlotKey) {
  return getSlotDef(slot);
}
