import type { MetadataRoute } from 'next';

const SITE = 'https://steavpn.stea.africa';

/*
 * Only indexable, useful public pages belong here.
 *
 * Do NOT put:
 * - admin
 * - dashboard
 * - checkout
 * - login/register
 * - Stripe return pages
 * - account/order URLs
 * - trial flows (results pages are transient post-action pages)
 *
 * Step-by-step per-device setup guides are published under /guide/.
 */
const pages = [
  { path: '/', changeFrequency: 'weekly' as const, priority: 1 },
  { path: '/vpn-for-china/', changeFrequency: 'weekly' as const, priority: 0.95 },
  { path: '/pricing/', changeFrequency: 'weekly' as const, priority: 0.9 },
  { path: '/servers/', changeFrequency: 'weekly' as const, priority: 0.85 },
  { path: '/about/', changeFrequency: 'monthly' as const, priority: 0.7 },
  { path: '/download/', changeFrequency: 'monthly' as const, priority: 0.8 },
  { path: '/guide/', changeFrequency: 'weekly' as const, priority: 0.9 },
  { path: '/guide/ios/', changeFrequency: 'monthly' as const, priority: 0.7 },
  { path: '/guide/android/', changeFrequency: 'monthly' as const, priority: 0.7 },
  { path: '/guide/windows/', changeFrequency: 'monthly' as const, priority: 0.7 },
  { path: '/guide/macos/', changeFrequency: 'monthly' as const, priority: 0.7 },
  { path: '/guide/linux/', changeFrequency: 'monthly' as const, priority: 0.7 },
  { path: '/faq/', changeFrequency: 'monthly' as const, priority: 0.7 },
  { path: '/support/', changeFrequency: 'monthly' as const, priority: 0.65 },
  { path: '/privacy/', changeFrequency: 'monthly' as const, priority: 0.4 },
  { path: '/websites/', changeFrequency: 'weekly' as const, priority: 0.65 },
  { path: '/terms/', changeFrequency: 'monthly' as const, priority: 0.4 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return pages.map((page) => ({
    url: `${SITE}${page.path}`,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
