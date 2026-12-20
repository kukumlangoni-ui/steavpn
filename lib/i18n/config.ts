export const locales = ['en', 'zh-CN'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'en';

export const localeNames: Record<Locale, string> = {
  en: 'English',
  'zh-CN': '简体中文',
};

export const languageStorageKey = 'stea-sites-language';

export function normalizeLocale(value: string | null | undefined): Locale | null {
  if (!value) return null;
  const normalized = value.trim();
  if (normalized === 'en') return 'en';
  if (normalized === 'zh-CN' || normalized === 'zh' || normalized === 'zh-SG' || normalized === 'zh-Hans') {
    return 'zh-CN';
  }
  return null;
}

export function browserLocaleToSupported(value: string | null | undefined): Locale {
  const lower = value?.toLowerCase() || '';
  return lower === 'zh' || lower.startsWith('zh-cn') || lower.startsWith('zh-sg') || lower.startsWith('zh-hans')
    ? 'zh-CN'
    : defaultLocale;
}
