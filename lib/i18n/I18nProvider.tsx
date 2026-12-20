'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  browserLocaleToSupported,
  defaultLocale,
  languageStorageKey,
  locales,
  normalizeLocale,
  type Locale,
} from './config';

import legacyEn from './dictionaries/en.json';
import legacyZhCN from './dictionaries/zh.json';
import sitesEn from '@/src/i18n/locales/en.json';
import sitesZhCN from '@/src/i18n/locales/zh-CN.json';

type TranslationDictionary = Record<string, any>;

function mergeDictionaries(...sources: TranslationDictionary[]): TranslationDictionary {
  return sources.reduce<TranslationDictionary>((merged, source) => {
    for (const [key, value] of Object.entries(source)) {
      if (
        value &&
        !Array.isArray(value) &&
        typeof value === 'object' &&
        merged[key] &&
        !Array.isArray(merged[key]) &&
        typeof merged[key] === 'object'
      ) {
        merged[key] = mergeDictionaries(merged[key], value as TranslationDictionary);
      } else {
        merged[key] = value;
      }
    }
    return merged;
  }, {});
}

const dictionaries: Record<Locale, TranslationDictionary> = {
  en: mergeDictionaries(legacyEn, sitesEn),
  'zh-CN': mergeDictionaries(legacyZhCN, sitesZhCN),
};

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: any;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function isValidLocale(value: string | null | undefined): value is Locale {
  return Boolean(value && (locales as readonly string[]).includes(value));
}

function readInitialLocale(): Locale {
  if (typeof window === 'undefined') {
    return defaultLocale;
  }

  try {
    const url = new URL(window.location.href);
    const queryLocale = url.searchParams.get('lang');

    const normalizedQuery = normalizeLocale(queryLocale);
    if (normalizedQuery) {
      return normalizedQuery;
    }

    const primarySaved = normalizeLocale(window.localStorage.getItem(languageStorageKey));
    if (primarySaved) return primarySaved;

    const saved = window.localStorage.getItem('stea-locale');
    const normalizedSaved = normalizeLocale(saved);
    if (normalizedSaved) {
      return normalizedSaved;
    }

    const legacy = window.localStorage.getItem('stea-lang');
    const normalizedLegacy = normalizeLocale(legacy);
    if (normalizedLegacy) {
      return normalizedLegacy;
    }

    return browserLocaleToSupported(navigator.language);
  } catch {
    // Storage/URL access may be unavailable.
  }

  return defaultLocale;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(defaultLocale);

  useEffect(() => {
    let initial = readInitialLocale();
    try {
      const query = new URL(window.location.href).searchParams.get('lang');
      const normalizedQuery = normalizeLocale(query);
      if (normalizedQuery) {
        initial = normalizedQuery;
      }
    } catch {
      // URL unavailable.
    }

    setLocaleState((current) => (current === initial ? current : initial));
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    document.documentElement.lang = locale === 'zh-CN' ? 'zh-CN' : 'en';

    try {
      window.localStorage.setItem(languageStorageKey, locale);
      window.localStorage.setItem('stea-locale', locale);
      window.localStorage.removeItem('stea-lang');
    } catch {
      // Ignore storage restrictions.
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    const supported = normalizeLocale(next);
    if (!supported || !isValidLocale(supported)) return;

    setLocaleState((current) => (current === supported ? current : supported));

    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('lang', supported);
        window.history.replaceState(window.history.state, '', url.toString());
      } catch {
        // URL update is optional.
      }
    }
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: dictionaries[locale] || dictionaries.en,
    }),
    [locale, setLocale]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useTranslation(): I18nContextValue {
  const context = useContext(I18nContext);

  if (!context) {
    throw new Error('useTranslation must be used inside I18nProvider');
  }

  return context;
}
