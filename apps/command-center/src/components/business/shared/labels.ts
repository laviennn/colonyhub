import type { ClientLocale, LeadSource, UnitSlug } from '@colonyhub/content/business';

/** The Colony Units as the public site names them, without the word Unit. */
export const UNIT_LABELS: Record<UnitSlug, string> = {
  strategy: 'Strategy',
  creative: 'Creative',
  'web-development': 'Build',
  growth: 'Growth',
  social: 'Social',
  'data-analytics': 'Data',
};

export const LOCALE_LABELS: Record<ClientLocale, string> = {
  id: 'Indonesia',
  en: 'Inggris',
};

export const SOURCE_LABELS: Record<LeadSource, string> = {
  instagram: 'Instagram',
  artikel: 'Artikel',
  iklan: 'Iklan',
  referensi: 'Referensi',
  pencarian: 'Pencarian',
  lainnya: 'Lainnya',
};

/** The options of a select or of choices, in the order of `labels`. */
export const optionsOf = <T extends string>(labels: Record<T, string>) => Object.entries<string>(labels);

/** For values that come back from a form as plain text. */
export const labelOf = (labels: Record<string, string>) => (value: string) => labels[value] ?? value;
