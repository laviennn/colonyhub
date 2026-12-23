import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  WORK_PAGE,
  alternateUrls,
  buildWebPageJsonLd,
  canonicalUrl,
  getDictionary,
  getPublicPagesContent,
  localePath,
  serializeJsonLd,
  type Locale,
} from '@colonyhub/content';
import { WORK_TEXT } from '@colonyhub/content/business';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { getPublicSettings } from '@/lib/public-settings';
import { listWork } from '@/lib/work';
import '@colonyhub/ui/styles/work.css';

export async function buildWorkMetadata(locale: Locale): Promise<Metadata> {
  if ((await listWork(locale)).length === 0) return {};
  const seo = (await getPublicSettings()).seo[locale].work;
  const canonical = canonicalUrl(locale, '/work');
  return {
    title: seo.title,
    description: seo.description,
    alternates: { canonical, languages: alternateUrls('/work') },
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
    twitter: { card: 'summary_large_image', title: seo.ogTitle, description: seo.ogDescription, images: ['/twitter-image'] },
  };
}

/** All published work. While there is none, this page does not exist. */
export async function WorkPageView({ locale }: { locale: Locale }) {
  const work = await listWork(locale);
  if (work.length === 0) notFound();
  const dict = getDictionary(locale);
  const copy = WORK_PAGE[locale];
  const text = WORK_TEXT[locale];
  const seo = (await getPublicSettings()).seo[locale].work;
  const jsonLd = serializeJsonLd(
    buildWebPageJsonLd({
      type: 'CollectionPage',
      canonical: canonicalUrl(locale, '/work'),
      name: seo.title,
      description: seo.description,
      inLanguage: locale,
    }),
  );
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <SiteHeader locale={locale} dict={dict} currentPath="/work" />
      <main id="main">
        <div className="wrap">
          <Breadcrumbs
            items={[{ label: getPublicPagesContent(locale).breadcrumbs.home, href: localePath(locale, '/') }, { label: copy.nav }]}
          />
        </div>
        <section className="page-hero" aria-labelledby="work-h1">
          <div className="wrap page-hero-grid">
            <p className="col-label col-label--dark">{copy.nav}</p>
            <div className="page-hero-main">
              <h1 id="work-h1">{copy.title}</h1>
              <p className="page-hero-lead">{copy.lead}</p>
            </div>
          </div>
        </section>
        <section className="band band--white" aria-label={copy.nav}>
          <div className="wrap">
            <div className="article-grid">
              {work.map(({ slug, title, summary, kind, clientName, year, heroImage }, index) => (
                <Link key={slug} className="article-card" href={localePath(locale, `/work/${slug}`)}>
                  <div style={{ display: 'grid', gap: 12 }}>
                    <span className="article-card-thumb">
                      {/* Not next/image: its cache would go on showing work that was withdrawn. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={heroImage.src}
                        alt={heroImage.alt}
                        width={heroImage.width}
                        height={heroImage.height}
                        loading={index < 2 ? undefined : 'lazy'}
                      />
                    </span>
                    <div className="article-card-meta">
                      <span className="article-series-pill">{text.kinds[kind]}</span>
                      {year ? <span>{year}</span> : null}
                    </div>
                    <h2>{title}</h2>
                    {clientName ? <p className="work-client">{clientName}</p> : null}
                    <p>{summary}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>
      <SiteFooter locale={locale} dict={dict} />
    </>
  );
}
