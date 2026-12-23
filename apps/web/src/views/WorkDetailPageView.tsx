import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  COLONY_UNITS,
  WORK_PAGE,
  alternateUrls,
  buildCreativeWorkJsonLd,
  canonicalUrl,
  getDictionary,
  getPublicPagesContent,
  localePath,
  serializeJsonLd,
  type Locale,
} from '@colonyhub/content';
import { WORK_TEXT, type PublicImage } from '@colonyhub/content/business';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { TestimonialBlock } from '@/components/TestimonialBlock';
import { getWork } from '@/lib/work';
import '@colonyhub/ui/styles/work.css';

export async function buildWorkDetailMetadata(locale: Locale, slug: string): Promise<Metadata> {
  const work = await getWork(locale, slug);
  if (!work) return {};
  const path = `/work/${slug}`;
  const canonical = canonicalUrl(locale, path);
  const { title, summary: description, heroImage } = work;
  const images = [{ url: heroImage.src, width: heroImage.width, height: heroImage.height, alt: heroImage.alt }];
  return {
    title: `${title} | colonyhub`,
    description,
    alternates: { canonical, languages: alternateUrls(path) },
    openGraph: {
      type: 'article',
      siteName: 'colonyhub',
      locale: locale === 'id' ? 'id_ID' : 'en_US',
      alternateLocale: locale === 'id' ? ['en_US'] : ['id_ID'],
      url: canonical,
      title,
      description,
      images,
    },
    twitter: { card: 'summary_large_image', title, description, images },
  };
}

export async function WorkDetailPageView({ locale, slug }: { locale: Locale; slug: string }) {
  const work = await getWork(locale, slug);
  if (!work) notFound();
  const dict = getDictionary(locale);
  const copy = WORK_PAGE[locale];
  const text = WORK_TEXT[locale];
  const path = `/work/${slug}`;
  const { kind, title, summary, clientName, year, heroImage, gallery, outcomes } = work;
  const units = COLONY_UNITS.filter((unit) => work.serviceSlugs.some((serviceSlug) => serviceSlug === unit.slug));
  const jsonLd = serializeJsonLd(
    buildCreativeWorkJsonLd({
      canonical: canonicalUrl(locale, path),
      name: title,
      description: summary,
      inLanguage: locale,
      imageUrl: heroImage.src,
      dateModified: work.publishedAt,
    }),
  );
  const facts = [
    ...(clientName ? [{ term: text.client, value: clientName }] : []),
    ...(year ? [{ term: text.year, value: String(year) }] : []),
    { term: text.units, value: units.map(({ officialName }) => officialName).join(', ') },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <SiteHeader locale={locale} dict={dict} currentPath={path} />
      <main id="main">
        <div className="wrap">
          <Breadcrumbs
            items={[
              { label: getPublicPagesContent(locale).breadcrumbs.home, href: localePath(locale, '/') },
              { label: copy.nav, href: localePath(locale, '/work') },
              { label: title },
            ]}
          />
        </div>
        <section className="page-hero" aria-labelledby="work-h1">
          <div className="wrap page-hero-grid">
            <p className="col-label col-label--dark">{text.kinds[kind]}</p>
            <div className="page-hero-main">
              <h1 id="work-h1">{title}</h1>
              <p className="page-hero-lead">{summary}</p>
              {kind === 'client' ? null : <p className="work-note">{text.kindNote[kind]}</p>}
              <dl className="work-facts">
                {facts.map(({ term, value }) => (
                  <div key={term}>
                    <dt>{term}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>
        <div className="wrap work-hero-image">
          <Picture image={heroImage} isFirst />
        </div>

        <Band id="context" label={text.challenge} text={work.challenge} />
        <Band id="role" label={text.execution} text={work.execution} />
        <Band id="approach" label={text.approach} text={work.approach} />

        {gallery.length > 0 ? (
          <section className="band band--white" aria-labelledby="work-gallery">
            <div className="wrap">
              <h2 id="work-gallery" className="band-heading">
                {text.gallery}
              </h2>
              <ul className="work-gallery">
                {gallery.map((image) => (
                  <li key={image.src}>
                    <Picture image={image} />
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ) : null}

        {outcomes.length > 0 ? (
          <section className="band" aria-labelledby="work-outcomes">
            <div className="wrap band-grid">
              <h2 id="work-outcomes" className="col-label col-label--dark">
                {text.outcomes}
              </h2>
              <div className="band-main">
                <ul className="work-outcomes">
                  {outcomes.map((outcome) => (
                    <li key={outcome.text}>
                      <strong>{outcome.text}</strong>
                      <span>
                        {text.source}: {outcome.source}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        ) : null}

        <TestimonialBlock locale={locale} workSlug={slug} />

        <section className="band" aria-labelledby="work-services">
          <div className="wrap band-grid">
            <p className="col-label col-label--dark">{copy.services}</p>
            <div className="band-main">
              <h2 id="work-services" className="band-heading">
                {copy.servicesHeading}
              </h2>
              <div className="related-links">
                {units.map((unit) => (
                  <Link
                    key={unit.slug}
                    className="related-unit-card"
                    href={localePath(locale, `/services/${unit.slug}`)}
                    style={{ '--c': unit.color } as React.CSSProperties}
                  >
                    <span className="swatch" aria-hidden="true" />
                    <strong>{unit.officialName}</strong>
                    <span>{unit.sub[locale]}</span>
                  </Link>
                ))}
              </div>
              <Link className="link-quiet link-quiet--dark" href={localePath(locale, '/work')}>
                {copy.allWork}
              </Link>
            </div>
          </div>
        </section>

        <section className="inner-cta">
          <div className="wrap inner-cta-inner">
            <div>
              <h2>{copy.ctaTitle}</h2>
              <p>{dict.cta.lead}</p>
            </div>
            <Link
              className="btn btn--lime btn--lg"
              href={localePath(locale, '/contact')}
              data-cta-id="work_bottom_cta"
              data-cta-location="work_cta"
            >
              {dict.cta.long}
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter locale={locale} dict={dict} />
    </>
  );
}

function Band({ id, label, text }: { id: string; label: string; text: string }) {
  return (
    <section className="band" aria-labelledby={`work-${id}`}>
      <div className="wrap band-grid">
        <h2 id={`work-${id}`} className="col-label col-label--dark">
          {label}
        </h2>
        <div className="band-main">
          <p className="work-text">{text}</p>
        </div>
      </div>
    </section>
  );
}

function Picture({ image: { src, width, height, alt }, isFirst }: { image: PublicImage; isFirst?: boolean }) {
  // Not next/image: its cache would go on showing an image that was taken off the site.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="work-image"
      src={src}
      width={width}
      height={height}
      alt={alt}
      fetchPriority={isFirst ? 'high' : undefined}
      loading={isFirst ? undefined : 'lazy'}
    />
  );
}
