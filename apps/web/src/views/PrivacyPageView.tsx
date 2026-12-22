import type { Metadata } from 'next';
import {
  alternateUrls,
  canonicalUrl,
  getDictionary,
  getPublicPagesContent,
  localePath,
  type Locale,
  fillContactTokens,
} from '@colonyhub/content';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { ManageConsentButton } from '@/components/ManageConsentButton';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { getPublicSettings } from '@/lib/public-settings';

export async function buildPrivacyMetadata(locale: Locale): Promise<Metadata> {
  const seo = (await getPublicSettings()).seo[locale]['privacy'];
  const canonical = canonicalUrl(locale, '/privacy');
  return {
    title: seo.title,
    description: seo.description,
    alternates: { canonical, languages: alternateUrls('/privacy') },
    openGraph: {
      type: 'website',
      siteName: 'colonyhub',
      locale: locale === 'id' ? 'id_ID' : 'en_US',
      alternateLocale: locale === 'id' ? ['en_US'] : ['id_ID'],
      url: canonical,
      title: seo.ogTitle,
      description: seo.ogDescription,
      images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: seo.title }],
    },
    twitter: {
      card: 'summary_large_image',
      title: seo.ogTitle,
      description: seo.ogDescription,
      images: ['/twitter-image'],
    },
  };
}

export async function PrivacyPageView({ locale }: { locale: Locale }) {
  // Contact details inside the policy follow Site Settings ({email}, {whatsapp}, {instagram}).
  const settings = await getPublicSettings();
  const fill = (text: string) => fillContactTokens(text, settings);
  const dict = getDictionary(locale);
  const pages = getPublicPagesContent(locale);
  const p = pages.privacyPage;

  return (
    <>
      <SiteHeader locale={locale} dict={dict} currentPath="/privacy" />

      <main id="main">
        <div className="wrap">
          <Breadcrumbs
            items={[
              { label: pages.breadcrumbs.home, href: localePath(locale, '/') },
              { label: pages.breadcrumbs.privacy },
            ]}
          />
        </div>

        <section className="page-hero" aria-labelledby="privacy-h1">
          <div className="wrap page-hero-grid">
            <p className="col-label col-label--dark">{p.label}</p>
            <div className="page-hero-main">
              <h1 id="privacy-h1">{p.title}</h1>
              <p className="page-hero-lead">{fill(p.lead)}</p>
            </div>
          </div>
        </section>

        <section className="band band--white">
          <div className="wrap band-grid">
            <p className="col-label col-label--dark">{p.label}</p>
            <div className="band-main">
              <p className="notice-box">{fill(p.draftNotice)}</p>

              <div className="legal-prose">
                {p.sections.map((sec) => (
                  <section key={sec.heading}>
                    <h2>{sec.heading}</h2>
                    {fill(sec.body)
                      .split('\n\n')
                      .map((text) => (
                        <p key={text}>{text}</p>
                      ))}
                  </section>
                ))}

                <section>
                  <h2>{p.cookieTableTitle}</h2>
                  <div className="cookie-table-wrap">
                    <table className="cookie-table">
                      <thead>
                        <tr>
                          {p.cookieTableHeaders.map((h) => (
                            <th key={h} scope="col">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {p.cookieRows.map((row) => (
                          <tr key={row.category}>
                            <td>
                              <strong>{row.category}</strong>
                            </td>
                            <td className="mono">{row.providers}</td>
                            <td>{row.purpose}</td>
                            <td>{row.basis}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <div style={{ marginTop: 24 }}>
                  <ManageConsentButton
                    label={p.manageConsentButton}
                    className="btn btn--lime"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} dict={dict} />
    </>
  );
}
