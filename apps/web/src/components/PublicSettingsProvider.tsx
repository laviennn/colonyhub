'use client';

import { createContext, useContext } from 'react';
import {
  CTA_SLOT_KEYS,
  DEFAULT_PUBLIC_SETTINGS,
  isExternalCtaHref,
  resolveCtaHref,
  type CtaSlotKey,
  type Locale,
} from '@colonyhub/content';
import type { ClientCta, ClientPublicSettings } from '@/lib/public-settings';

const PublicSettingsContext = createContext<ClientPublicSettings | null>(null);

export function PublicSettingsProvider({
  value,
  children,
}: {
  value: ClientPublicSettings;
  children: React.ReactNode;
}) {
  return <PublicSettingsContext.Provider value={value}>{children}</PublicSettingsContext.Provider>;
}

function defaultsFor(locale: Locale): ClientPublicSettings {
  const cta = Object.fromEntries(
    CTA_SLOT_KEYS.map((slot) => {
      const href = resolveCtaHref(DEFAULT_PUBLIC_SETTINGS, slot, locale);
      return [slot, { label: DEFAULT_PUBLIC_SETTINGS.cta[slot].locales[locale].label, href, external: isExternalCtaHref(href) }];
    }),
  ) as Record<CtaSlotKey, ClientCta>;
  return {
    email: DEFAULT_PUBLIC_SETTINGS.contact.email,
    whatsappDisplay: DEFAULT_PUBLIC_SETTINGS.contact.whatsappDisplay,
    cta,
  };
}

/** Published settings for client components; falls back to the built-in defaults outside a provider. */
export function usePublicSettings(locale: Locale): ClientPublicSettings {
  return useContext(PublicSettingsContext) ?? defaultsFor(locale);
}

/** Props for an anchor/Link that follows one CTA slot (adds target/rel for WhatsApp and email). */
export function ctaAnchorProps(cta: ClientCta): { href: string; target?: string; rel?: string } {
  if (!cta.external) return { href: cta.href };
  return cta.href.startsWith('mailto:') ? { href: cta.href } : { href: cta.href, target: '_blank', rel: 'noopener noreferrer' };
}
