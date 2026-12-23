import Link from 'next/link';
import {
  COLONY_UNITS,
  WORK_PAGE,
  buildMailtoHref,
  localePath,
  resolveCtaHref,
  type Dictionary,
  type Locale,
} from '@colonyhub/content';
import { ManageConsentButton } from '@/components/ManageConsentButton';
import { getPublicSettings } from '@/lib/public-settings';
import { siteHasWork } from '@/lib/work';

type SiteFooterProps = {
  locale: Locale;
  dict: Dictionary;
};

export async function SiteFooter({ locale, dict }: SiteFooterProps) {
  const [settings, hasWork] = await Promise.all([getPublicSettings(), siteHasWork()]);
  const waHref = resolveCtaHref(settings, 'footer_whatsapp', locale);
  const instagram = settings.social.instagram;

  return (
    <footer className="site-footer">
      <div className="wrap footer-cols">
        <div>
          <p className="f-title">{dict.nav.services}</p>
          <ul>
            {COLONY_UNITS.map((unit) => (
              <li key={unit.slug}>
                <Link href={localePath(locale, `/services/${unit.slug}`)}>
                  {unit.officialName}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="f-title">{dict.ft.company}</p>
          <ul>
            {hasWork ? (
              <li>
                <Link href={localePath(locale, '/work')}>{WORK_PAGE[locale].nav}</Link>
              </li>
            ) : null}
            <li>
              <Link href={localePath(locale, '/approach')}>{dict.nav.approach}</Link>
            </li>
            <li>
              <Link href={localePath(locale, '/insights')}>{dict.nav.insights}</Link>
            </li>
            <li>
              <Link href={localePath(locale, '/about')}>{dict.nav.about}</Link>
            </li>
            <li>
              <Link href={localePath(locale, '/contact')}>{dict.ft.contact}</Link>
            </li>
            <li>
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                data-cta-id="footer_whatsapp_link"
                data-cta-location="footer"
              >
                {settings.cta.footer_whatsapp.locales[locale].label}
              </a>
            </li>
            <li>
              <a
                href={buildMailtoHref(settings.contact.email)}
                data-cta-id="footer_email_link"
                data-cta-location="footer"
              >
                {settings.contact.email}
              </a>
            </li>
{instagram.enabled ? (
            <li>
              <a
                href={instagram.url}
                target="_blank"
                rel="noopener noreferrer"
                data-cta-id="footer_instagram_link"
                data-cta-location="footer"
              >
                Instagram ({instagram.handle})
              </a>
            </li>
            ) : null}
          </ul>
        </div>
        <div>
          <p className="f-title">{dict.ft.legal}</p>
          <ul>
            <li>
              <Link href={localePath(locale, '/privacy')}>{dict.ft.privacy}</Link>
            </li>
            <li>
              <ManageConsentButton
                label={locale === 'id' ? 'Pengaturan cookie' : 'Cookie settings'}
              />
            </li>
          </ul>
        </div>
        <p className="f-tag">
          Grow together.
          <br />
          Move as one.
        </p>
      </div>
      <p className="f-word" aria-hidden="true">
        colony<span>hub</span>
      </p>
      <div className="wrap f-base mono">
        <span>© 2026 colonyhub</span>
        <span>{dict.ft.proto}</span>
      </div>
    </footer>
  );
}
