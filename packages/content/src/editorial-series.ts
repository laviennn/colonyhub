import { PRODUCTION_ORIGIN, type Locale } from './locales';

export const EDITORIAL_SERIES_KEYS = ['notes-from-work', 'ai', 'insights-default'] as const;
export type EditorialSeriesKey = (typeof EDITORIAL_SERIES_KEYS)[number];

export type EditorialCoverKey = 'notes-from-work:v1' | 'ai:v1' | 'insights-default:v1';

export type CoverAssetEntry = {
  coverKey: EditorialCoverKey;
  seriesKey: EditorialSeriesKey;
  version: 'v1';
  sourceSvg: string;
  cardWebp: { path: string; width: 640; height: 360 };
  heroWebp: { path: string; width: 1280; height: 720 };
  socialJpeg: { path: string; width: 1200; height: 630 };
  focalPoint: { x: number; y: number; cssPosition: string };
  alt: Record<Locale, string>;
  creator: string;
  license: string;
};

export type EditorialSeriesDefinition = {
  key: EditorialSeriesKey;
  label: Record<Locale, string>;
  description: Record<Locale, string>;
  activeCoverKey: EditorialCoverKey;
};

export const COVER_ASSET_MANIFEST: Readonly<Record<EditorialCoverKey, CoverAssetEntry>> = {
  'notes-from-work:v1': {
    coverKey: 'notes-from-work:v1',
    seriesKey: 'notes-from-work',
    version: 'v1',
    sourceSvg: '/images/insights/series/notes-from-work/v1/source.svg',
    cardWebp: { path: '/images/insights/series/notes-from-work/v1/card-640x360.webp', width: 640, height: 360 },
    heroWebp: { path: '/images/insights/series/notes-from-work/v1/hero-1280x720.webp', width: 1280, height: 720 },
    socialJpeg: { path: '/images/insights/series/notes-from-work/v1/social-1200x630.jpg', width: 1200, height: 630 },
    focalPoint: { x: 0.5, y: 0.48, cssPosition: '50% 48%' },
    alt: {
      en: 'Editorial illustration of a studio designer leaning over a proof sheet at a desk, folding a lime-marked corner to note a revision.',
      id: 'Ilustrasi editorial desainer studio membungkuk di meja memeriksa lembar proof sambil melipat sudut bertanda lime untuk revisi.',
    },
    creator: 'colonyhub Creative Unit',
    license: 'Original in-house work owned by colonyhub (all rights reserved)',
  },
  'ai:v1': {
    coverKey: 'ai:v1',
    seriesKey: 'ai',
    version: 'v1',
    sourceSvg: '/images/insights/series/ai/v1/source.svg',
    cardWebp: { path: '/images/insights/series/ai/v1/card-640x360.webp', width: 640, height: 360 },
    heroWebp: { path: '/images/insights/series/ai/v1/hero-1280x720.webp', width: 1280, height: 720 },
    socialJpeg: { path: '/images/insights/series/ai/v1/social-1200x630.jpg', width: 1200, height: 630 },
    focalPoint: { x: 0.5, y: 0.46, cssPosition: '50% 46%' },
    alt: {
      en: 'Editorial illustration of a studio colleague comparing two translucent output sheets side by side with a raised eyebrow.',
      id: 'Ilustrasi editorial rekan studio membandingkan dua lembar keluaran transparan secara berdampingan dengan ekspresi cermat.',
    },
    creator: 'colonyhub Creative Unit',
    license: 'Original in-house work owned by colonyhub (all rights reserved)',
  },
  'insights-default:v1': {
    coverKey: 'insights-default:v1',
    seriesKey: 'insights-default',
    version: 'v1',
    sourceSvg: '/images/insights/series/insights-default/v1/source.svg',
    cardWebp: { path: '/images/insights/series/insights-default/v1/card-640x360.webp', width: 640, height: 360 },
    heroWebp: { path: '/images/insights/series/insights-default/v1/hero-1280x720.webp', width: 1280, height: 720 },
    socialJpeg: { path: '/images/insights/series/insights-default/v1/social-1200x630.jpg', width: 1200, height: 630 },
    focalPoint: { x: 0.5, y: 0.48, cssPosition: '50% 48%' },
    alt: {
      en: 'Editorial illustration of a studio colleague glancing up from an open sketchbook with a pencil behind one ear and a finger holding the page.',
      id: 'Ilustrasi editorial rekan studio menoleh dari buku sketsa terbuka dengan pensil di telinga dan satu jari menjaga halaman.',
    },
    creator: 'colonyhub Creative Unit',
    license: 'Original in-house work owned by colonyhub (all rights reserved)',
  },
};

export const EDITORIAL_SERIES: readonly EditorialSeriesDefinition[] = [
  {
    key: 'notes-from-work',
    label: { en: 'Notes From Work', id: 'Catatan Kerja' },
    description: {
      en: 'Practical notes, trade-offs, and proofs from active studio engagements.',
      id: 'Catatan praktis, trade-off, dan hasil kerja dari proyek studio yang sedang berjalan.',
    },
    activeCoverKey: 'notes-from-work:v1',
  },
  {
    key: 'ai',
    label: { en: 'AI', id: 'AI' },
    description: {
      en: 'Evaluating AI workflows, search behavior, and applied engineering with clear trade-offs.',
      id: 'Evaluasi alur kerja AI, perilaku pencarian, dan rekayasa terapan beserta trade-off-nya.',
    },
    activeCoverKey: 'ai:v1',
  },
  {
    key: 'insights-default',
    label: { en: 'Insights', id: 'Insights' },
    description: {
      en: 'General guides and studio perspectives across strategy, design, build, and growth.',
      id: 'Panduan umum dan sudut pandang studio seputar strategi, desain, build, dan growth.',
    },
    activeCoverKey: 'insights-default:v1',
  },
];

export const DEFAULT_EDITORIAL_SERIES_KEY: EditorialSeriesKey = 'insights-default';
export const DEFAULT_COVER_KEY: EditorialCoverKey = 'insights-default:v1';

export function isEditorialSeriesKey(value: unknown): value is EditorialSeriesKey {
  return typeof value === 'string' && (EDITORIAL_SERIES_KEYS as readonly string[]).includes(value);
}

export function isEditorialCoverKey(value: unknown): value is EditorialCoverKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(COVER_ASSET_MANIFEST, value);
}

/**
 * Resolves the editorial series strictly from the explicit `seriesKey`.
 * Never guesses a series from article title, category, or tags.
 */
export function resolveEditorialSeries(seriesKey: unknown): EditorialSeriesDefinition {
  if (isEditorialSeriesKey(seriesKey)) {
    return EDITORIAL_SERIES.find((s) => s.key === seriesKey) ?? EDITORIAL_SERIES[2]!;
  }
  return EDITORIAL_SERIES.find((s) => s.key === DEFAULT_EDITORIAL_SERIES_KEY)!;
}

/**
 * Resolves the active cover key for an editorial series.
 * Tags never alter the resolved cover key.
 */
export function resolveCoverKeyForSeries(seriesKey: unknown): EditorialCoverKey {
  return resolveEditorialSeries(seriesKey).activeCoverKey;
}

/**
 * Resolves a cover asset by immutable `coverKey` first (for scheduled/published snapshots),
 * falling back to `seriesKey`, then `insights-default:v1`.
 */
export function resolveCoverAsset(options: {
  coverKey?: unknown;
  seriesKey?: unknown;
}): CoverAssetEntry {
  if (isEditorialCoverKey(options.coverKey)) {
    return COVER_ASSET_MANIFEST[options.coverKey];
  }
  const bySeries = resolveCoverKeyForSeries(options.seriesKey);
  return COVER_ASSET_MANIFEST[bySeries] ?? COVER_ASSET_MANIFEST[DEFAULT_COVER_KEY];
}

export function getEditorialSeriesLabel(seriesKey: unknown, locale: Locale): string {
  return resolveEditorialSeries(seriesKey).label[locale];
}

export function toAbsoluteAssetUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const normalized = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${PRODUCTION_ORIGIN}${normalized}`;
}

const TAG_MAX_COUNT = 10;
const TAG_MAX_LEN = 40;

/** Normalizes optional editorial tags. Tags are cross-series metadata and never affect cover selection. */
export function normalizeArticleTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const clean = raw
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, TAG_MAX_LEN);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= TAG_MAX_COUNT) break;
  }
  return out;
}
