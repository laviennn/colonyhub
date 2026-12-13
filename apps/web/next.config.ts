import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  transpilePackages: ['@colonyhub/ui', '@colonyhub/content', '@colonyhub/db'],
  trailingSlash: false,
  poweredByHeader: false,
  experimental: {
    // Multiple root layouts ((en), (id)): unmatched URLs need a document-level 404.
    globalNotFound: true,
  },
  async redirects() {
    return [
      {
        source: '/en',
        destination: '/',
        permanent: true,
      },
      {
        source: '/en/:path*',
        destination: '/:path*',
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
