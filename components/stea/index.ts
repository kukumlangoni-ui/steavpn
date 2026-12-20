/**
 * STEA Product-Family Primitives — barrel export.
 *
 * Single import surface for the canonical STEA design system. Other STEA
 * products (Classroom / Websites / 360) can copy this folder verbatim and
 * swap the product name passed to <SteaBrand product="…"/>.
 *
 *   import { SteaBrand, SteaButton, SteaCard, SteaStatus, SteaLoader } from '@/components/stea';
 */

export { default as SteaMark } from './SteaMark';
export { default as SteaBrand } from './SteaBrand';
export type { SteaProduct } from './SteaBrand';
export { default as SteaButton } from './SteaButton';
export type { SteaButtonVariant, SteaButtonSize } from './SteaButton';
export { default as SteaCard } from './SteaCard';
export type { SteaCardVariant } from './SteaCard';
export { default as SteaStatusBadge, SteaStatusDot } from './SteaStatus';
export type { SteaStatusKind } from './SteaStatus';
export { default as SteaLoader, SteaLoaderSkeleton, SteaLoaderPage } from './SteaLoader';
