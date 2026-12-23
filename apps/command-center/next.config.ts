import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // The local fallback store reads below the working directory, so tracing takes the whole app folder along.
  // With the build cache in it the functions get too large and Vercel splits them past the limit of the plan.
  outputFileTracingExcludes: {
    '/**': ['.next*/cache/**', '.next*/types/**', 'src/**', 'e2e*/**', 'test-results/**', '*.tsbuildinfo'],
  },
  transpilePackages: ['@colonyhub/ui', '@colonyhub/content', '@colonyhub/db'],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-Robots-Tag',
            value: 'noindex, nofollow, noarchive',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
