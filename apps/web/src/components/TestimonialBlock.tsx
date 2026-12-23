import type { Locale } from '@colonyhub/content';
import type { UnitSlug } from '@colonyhub/content/business';
import { listQuotes } from '@/lib/work';

const TEXT: Record<Locale, { label: string; heading: string; translated: string }> = {
  en: { label: 'From clients', heading: 'What clients say.', translated: 'Translated from Indonesian' },
  id: { label: 'Dari klien', heading: 'Kata klien.', translated: 'Diterjemahkan dari bahasa Inggris' },
};

/**
 * Quotes that clients wrote and agreed to show, about one unit or one piece of work. Nothing at all
 * while there are none. No review markup: these are chosen by colonyhub, so they are not a rating.
 */
export async function TestimonialBlock({ locale, ...filter }: { locale: Locale; unit?: UnitSlug; workSlug?: string }) {
  const quotes = await listQuotes({ locale, ...filter });
  if (quotes.length === 0) return null;
  const text = TEXT[locale];
  return (
    <section className="band" aria-labelledby="testimonials-h2">
      <div className="wrap band-grid">
        <p className="col-label col-label--dark">{text.label}</p>
        <div className="band-main">
          <h2 id="testimonials-h2" className="band-heading">
            {text.heading}
          </h2>
          {quotes.map(({ id, locale: written, quote, translation, personName, personRole }) => (
            <figure key={id} className="spec-card" style={{ margin: 0 }}>
              <blockquote style={{ margin: 0, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }} lang={written === locale ? undefined : written}>
                <p className="page-hero-lead">{quote}</p>
              </blockquote>
              {translation ? (
                <div>
                  <p className="band-lead">
                    <strong>{text.translated}</strong>
                  </p>
                  <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{translation}</p>
                </div>
              ) : null}
              <figcaption>
                <strong>{personName}</strong>
                {personRole ? `, ${personRole}` : null}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}
