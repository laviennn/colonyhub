import type { NextConfig } from 'next';

/**
 * The pages that clients open with a link, and their API. The address holds the key to a document, so it
 * goes to nobody else, and the policy lets nothing load or send outside this site. Scripts and styles that
 * Next puts in the page itself are inline; React needs eval for its messages in development only.
 */
const REVIEW_HEADERS = [
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
  { key: 'Cache-Control', value: 'private, no-store' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
      "style-src 'self' 'unsafe-inline'",
      // The images of a portfolio page that waits for permission.
      "img-src 'self' https://*.public.blob.vercel-storage.com",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
  },
];

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // The local fallback store reads below the working directory, so tracing takes the whole app folder along.
  // With the build cache in it the functions get too large and Vercel splits them past the limit of the plan.
  outputFileTracingExcludes: {
    '/**': ['.next*/cache/**', '.next*/types/**', 'src/**', 'e2e*/**', 'test-results/**', '*.tsbuildinfo'],
  },
  transpilePackages: ['@colonyhub/ui', '@colonyhub/content', '@colonyhub/db'],
  trailingSlash: false,
  poweredByHeader: false,
  // Title and description always in the head: streamed into the body, many readers of a page miss them.
  htmlLimitedBots: /.*/,
  experimental: {
    // Multiple root layouts ((en), (id)): unmatched URLs need a document-level 404.
    globalNotFound: true,
  },
  async headers() {
    return ['/review/:path*', '/:locale(en|id)/review/:path*', '/api/review/:path*'].map((source) => ({
      source,
      headers: REVIEW_HEADERS,
    }));
  },
  async redirects() {
    return [
      {
        source: '/en',
        destination: '/',
        permanent: true,
      },
      {
        // Not the client pages: a redirect from here is sent without the headers above, so a route does it.
        source: '/en/:first((?!review/)[^/]+)/:path*',
        destination: '/:first/:path*',
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
