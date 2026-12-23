import type { ClientLocale } from '@colonyhub/content/business';
import { buildMailtoHref, buildWhatsappHref } from '@colonyhub/content';
import { HubMarkDefs } from '@colonyhub/ui';
import { getPublicSettings } from '@/lib/public-settings';
import { CONTACT_BOTH, REVIEW_COPY } from './copy';

/**
 * The page around every document that a client opens with a link. It is not the shell of the site: no
 * trackers, no cookie notice, no chat button and no menu, and no address of another site is loaded.
 *
 * `locale` is null when nothing can be shown. The page is then the same for every link, in both languages.
 */
export async function ReviewShell({ locale, children }: { locale: ClientLocale | null; children: React.ReactNode }) {
  const { contact } = await getPublicSettings();
  const copy = locale && REVIEW_COPY[locale];
  return (
    <html lang={locale ?? 'en'}>
      <body className="rv">
        <HubMarkDefs />
        <a className="skip-link" href="#main">
          {copy?.skip ?? REVIEW_COPY.en.skip}
        </a>
        <header className="rv-top">
          <div className="wrap">
            <p className="rv-brand">
              <svg className="mark-dark" aria-hidden="true">
                <use href="#hub-mark" />
              </svg>
              <span>colonyhub</span>
            </p>
          </div>
        </header>
        {children}
        <footer className="rv-contact" id="contact" tabIndex={-1} aria-labelledby="contact-heading">
          <div className="wrap">
            <h2 id="contact-heading">{copy?.contact.heading ?? CONTACT_BOTH}</h2>
            {copy ? <p>{copy.contact.body}</p> : null}
            <ul className="rv-channels">
              <li>
                <span>WhatsApp</span>
                {/* Without a text about the document: this address goes to another company. */}
                <a href={buildWhatsappHref(contact.whatsappDigits)} target="_blank" rel="noopener noreferrer">
                  {contact.whatsappDisplay}
                </a>
              </li>
              <li>
                <span>Email</span>
                <a href={buildMailtoHref(contact.email)} rel="noreferrer">
                  {contact.email}
                </a>
              </li>
            </ul>
            {copy ? <p className="rv-private">{copy.contact.privateLink}</p> : null}
          </div>
        </footer>
      </body>
    </html>
  );
}
