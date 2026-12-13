import Link from 'next/link';
import {
  isExternalCtaHref,
  resolveCtaHref,
  type CtaSlotKey,
  type Locale,
  type ResolvedPublicSettings,
} from '@colonyhub/content';

/**
 * Server-rendered CTA that follows a Site Settings slot: label, destination and href come from
 * the published snapshot. Internal destinations use next/link; WhatsApp opens in a new tab.
 */
export function CtaLink({
  settings,
  slot,
  locale,
  className,
  ctaId,
  location,
  icon,
}: {
  settings: ResolvedPublicSettings;
  slot: CtaSlotKey;
  locale: Locale;
  className: string;
  ctaId: string;
  location: string;
  icon?: React.ReactNode;
}) {
  const href = resolveCtaHref(settings, slot, locale);
  const label = settings.cta[slot].locales[locale].label;
  const content = icon ? (
    <>
      <span>{label}</span>
      {icon}
    </>
  ) : (
    label
  );

  if (!isExternalCtaHref(href)) {
    return (
      <Link className={className} href={href} data-cta-id={ctaId} data-cta-location={location}>
        {content}
      </Link>
    );
  }
  const newTab = href.startsWith('https://');
  return (
    <a
      className={className}
      href={href}
      target={newTab ? '_blank' : undefined}
      rel={newTab ? 'noopener noreferrer' : undefined}
      data-cta-id={ctaId}
      data-cta-location={location}
    >
      {content}
    </a>
  );
}
