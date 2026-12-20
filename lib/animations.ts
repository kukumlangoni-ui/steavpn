import type { Variants } from 'framer-motion';

export type SectionId =
  | 'home'
  | 'websites'
  | 'download'
  | 'pricing'
  | 'servers'
  | 'guide'
  | 'faq'
  | 'support'
  | 'dashboard';

export interface SectionMeta {
  id: SectionId;
  label: string;
  href: string;
  external?: boolean;
}

export const SECTIONS: SectionMeta[] = [
  { id: 'home', label: 'Home', href: '/' },
  {
    id: 'websites',
    label: 'Websites',
    href: 'https://sites.stea.africa/',
    external: true,
  },
  { id: 'servers', label: 'Servers', href: '/servers' },
  { id: 'pricing', label: 'Pricing', href: '/pricing' },
  { id: 'guide', label: 'Guide', href: '/guide' },
  { id: 'faq', label: 'FAQ', href: '/faq' },
  { id: 'support', label: 'Support', href: '/support' },
  { id: 'dashboard', label: 'Dashboard', href: '/dashboard' },
];

// Map section id to route path
export function sectionPath(id: SectionId): string {
  const s = SECTIONS.find(s => s.id === id);
  return s ? s.href : '/';
}

export function sectionFromHash(hash: string): SectionId {
  const clean = (hash || '').replace('#', '') as SectionId;
  if (SECTIONS.some((s) => s.id === clean)) return clean;
  return 'home';
}

export function hashFromSection(id: SectionId): string {
  return `#${id}`;
}

/* -------------------------------------------------------------------------- */
/*                                   EXIT                                     */
/* -------------------------------------------------------------------------- */

export const exitVariant: Variants = {
  exit: {
    opacity: 0,
    filter: 'blur(2px)',
    scale: 0.995,
    y: -10,
    transition: { duration: 0.3, ease: [0.22, 1, 0.36, 1] },
  },
};

/* -------------------------------------------------------------------------- */
/*                         PER-SECTION ENTRANCE VARIANTS                      */
/* -------------------------------------------------------------------------- */

export const homeVariants: Variants = {
  initial: { opacity: 0, scale: 0.95 },
  animate: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] },
  },
  ...exitVariant,
};

export const featuresVariants: Variants = {
  initial: { opacity: 0, y: 24 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] },
  },
  ...exitVariant,
};

export const pricingVariants: Variants = {
  initial: { opacity: 0, x: -80 },
  animate: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] },
  },
  ...exitVariant,
};

export const serversVariants: Variants = {
  initial: { opacity: 0, y: 24 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.7, ease: [0.22, 1, 0.36, 1] },
  },
  ...exitVariant,
};

export const guideVariants: Variants = {
  initial: { opacity: 0, x: -50, y: 50 },
  animate: {
    opacity: 1,
    x: 0,
    y: 0,
    transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] },
  },
  ...exitVariant,
};

export const faqVariants: Variants = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: { staggerChildren: 0.1, delayChildren: 0.2, ease: [0.22, 1, 0.36, 1] },
  },
  ...exitVariant,
};

export const supportVariants: Variants = {
  initial: { opacity: 0, y: 100 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] },
  },
  ...exitVariant,
};

export const faqItemVariants: Variants = {
  initial: { opacity: 0, y: 22 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] },
  },
};

/* Staggered children used by feature cards, pricing cards, server items */
export const staggerContainer: Variants = {
  animate: { transition: { staggerChildren: 0.08, delayChildren: 0.15 } },
};
export const cardItemVariants: Variants = {
  initial: { opacity: 0, y: 22 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] },
  },
};
