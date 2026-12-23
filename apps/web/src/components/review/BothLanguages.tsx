import type { ClientLocale } from '@colonyhub/content/business';

const LOCALES: ClientLocale[] = ['en', 'id'];

/** One message in both languages, for a page that does not know the language of the reader. */
export function BothLanguages({
  copy,
  children,
}: {
  copy: Record<ClientLocale, { heading: string; body: string }>;
  children?: React.ReactNode;
}) {
  return (
    <main id="main" className="wrap rv-notice">
      {LOCALES.map((locale) => {
        const Heading = locale === 'en' ? 'h1' : 'h2';
        return (
          <section key={locale} lang={locale}>
            <Heading>{copy[locale].heading}</Heading>
            <p>{copy[locale].body}</p>
          </section>
        );
      })}
      {children}
    </main>
  );
}
