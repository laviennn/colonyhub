import {
  PRODUCTION_ORIGIN,
  canonicalUrl,
  getDictionary,
  getRssFeedPath,
  getRssFeedTitle,
  type Locale,
} from '@colonyhub/content';
import { getTrackingSettings } from '@colonyhub/db';
import { HubMarkDefs, PageRules } from '@colonyhub/ui';
import { AgentTools } from '@/components/AgentTools';
import { AnalyticsBridge } from '@/components/AnalyticsBridge';
import { CookieConsent } from '@/components/CookieConsent';
import { PublicSettingsProvider } from '@/components/PublicSettingsProvider';
import { RouteProgressBar } from '@/components/RouteProgressBar';
import { TrackingScripts } from '@/components/TrackingScripts';
import { CONSENT_HEAD_SCRIPT } from '@/lib/consent';
import { getPublicSettings, toClientSettings } from '@/lib/public-settings';
import { siteHasWork } from '@/lib/work';
import '@fontsource/sora/400.css';
import '@fontsource/sora/600.css';
import '@fontsource/sora/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@colonyhub/ui/styles/tokens.css';
import '@colonyhub/ui/styles/base.css';
import '@colonyhub/ui/styles/homepage.css';
import '@colonyhub/ui/styles/pages.css';

export async function LocaleShell({
  locale,
  children,
}: {
  locale: Locale;
  children: React.ReactNode;
}) {
  const dict = getDictionary(locale);
  const [tracking, settings, hasWork] = await Promise.all([getTrackingSettings(), getPublicSettings(), siteHasWork()]);

  return (
    <html lang={locale} suppressHydrationWarning>
      {/* eslint-disable-next-line @next/next/no-head-element */}
      <head>
        <script dangerouslySetInnerHTML={{ __html: CONSENT_HEAD_SCRIPT }} />
        <noscript>
          <style>{'.consent-banner{display:none}'}</style>
        </noscript>
        <link
          rel="alternate"
          type="application/rss+xml"
          title={getRssFeedTitle(locale)}
          href={`${PRODUCTION_ORIGIN}${getRssFeedPath(locale)}`}
        />
      </head>
      <body>
        <HubMarkDefs />
        <RouteProgressBar />
        <PageRules />
        <a className="skip-link" href="#main">
          {dict.skip}
        </a>
        <TrackingScripts
          config={{
            enabled: tracking.enabled,
            ga4MeasurementId: tracking.ga4MeasurementId,
            gtmContainerId: tracking.gtmContainerId,
            metaPixelId: tracking.metaPixelId,
          }}
        />
        <AnalyticsBridge locale={locale} />
        <PublicSettingsProvider value={toClientSettings(settings, locale, hasWork)}>{children}</PublicSettingsProvider>
        <CookieConsent locale={locale} />
        <AgentTools
          contact={{ email: settings.contact.email, whatsapp: settings.contact.whatsappDisplay, page: canonicalUrl(locale, '/contact') }}
        />
      </body>
    </html>
  );
}
