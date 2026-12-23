import { cache } from 'react';
import {
  CTA_SLOT_KEYS,
  DEFAULT_PUBLIC_SETTINGS,
  isExternalCtaHref,
  resolveCtaHref,
  resolvePublicSettings,
  type CtaSlotKey,
  type Locale,
  type ResolvedPublicSettings,
} from '@colonyhub/content';
import { readPublishedSettings } from '@colonyhub/db';

export type PublicSettingsState = {
  settings: ResolvedPublicSettings;
  versionNo: number | null;
  /** 'published' | 'defaults' (nothing published) | 'stale' (DB failed, last good snapshot) | 'fallback' (DB failed, no snapshot yet) */
  source: 'published' | 'defaults' | 'stale' | 'fallback';
};

// Last snapshot successfully read in this server instance, kept for DB outages.
let lastGood: PublicSettingsState | null = null;

/**
 * One published snapshot per server render (React cache dedupes calls within a request).
 * Drafts are never read here. Empty storage means the built-in defaults; a failing database keeps
 * the last good snapshot when one exists, otherwise the defaults, and the failure is logged.
 */
export const getPublicSettingsState = cache(async (): Promise<PublicSettingsState> => {
  try {
    const published = await readPublishedSettings();
    const state: PublicSettingsState = published.version
      ? { settings: resolvePublicSettings(published.overrides), versionNo: published.version.versionNo, source: 'published' }
      : { settings: DEFAULT_PUBLIC_SETTINGS, versionNo: null, source: 'defaults' };
    lastGood = state;
    return state;
  } catch (err) {
    console.error('[public-settings] could not read the published snapshot', err instanceof Error ? err.message : err);
    return lastGood
      ? { ...lastGood, source: 'stale' }
      : { settings: DEFAULT_PUBLIC_SETTINGS, versionNo: null, source: 'fallback' };
  }
});

export async function getPublicSettings(): Promise<ResolvedPublicSettings> {
  return (await getPublicSettingsState()).settings;
}

export type ClientCta = { label: string; href: string; external: boolean };

/** The only published values client components need, for one locale. */
export type ClientPublicSettings = {
  email: string;
  whatsappDisplay: string;
  cta: Record<CtaSlotKey, ClientCta>;
  /** Only there when the menu has a Work link. */
  hasWork?: true;
};

export function toClientSettings(settings: ResolvedPublicSettings, locale: Locale, hasWork = false): ClientPublicSettings {
  const cta = Object.fromEntries(
    CTA_SLOT_KEYS.map((slot) => {
      const href = resolveCtaHref(settings, slot, locale);
      return [slot, { label: settings.cta[slot].locales[locale].label, href, external: isExternalCtaHref(href) }];
    }),
  ) as Record<CtaSlotKey, ClientCta>;
  return { email: settings.contact.email, whatsappDisplay: settings.contact.whatsappDisplay, cta, ...(hasWork && { hasWork }) };
}
