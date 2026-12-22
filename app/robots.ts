import type { MetadataRoute } from 'next';

const SITE = 'https://steavpn.stea.africa';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        /*
         * Private pages use explicit noindex metadata so crawlers can fetch
         * them and read the directive. We do not disallow them here.
         *
         * Only block internal/backend namespaces and generated utility URLs
         * that never need indexing.
         */
        allow: '/',
        disallow: [
          '/api/',
          '/offline.html',
          '/offline',
        ],
      },
    ],
    sitemap: `${SITE}/sitemap.xml`,
    host: SITE,
  };
}
