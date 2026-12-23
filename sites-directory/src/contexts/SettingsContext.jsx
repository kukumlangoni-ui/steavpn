import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { getTranslation } from '../i18n';

const SettingsContext = createContext();

export function SettingsProvider({ children }) {
  const [theme, setThemeState] = useState(() => {
    try {
      return localStorage.getItem('stea_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  
  const [language, setLanguage] = useState(() => {
    try {
      const isExplicit = localStorage.getItem("stea_lang_explicit");
      if (isExplicit === "true") {
        return localStorage.getItem('stea_lang') || 'en';
      }
      return 'en';
    } catch {
      return 'en';
    }
  });

  useEffect(() => {
    const syncTheme = (event) => {
      if (event.key === 'stea_theme' || event.key === null) {
        try { setThemeState(localStorage.getItem('stea_theme') === 'dark' ? 'dark' : 'light'); }
        catch { /* continue with the current setting */ }
      }
    };
    const restoreTheme = () => syncTheme({key:'stea_theme'});
    window.addEventListener('storage', syncTheme);
    window.addEventListener('pageshow', restoreTheme);
    restoreTheme();
    return () => {window.removeEventListener('storage', syncTheme);window.removeEventListener('pageshow', restoreTheme);};
  }, []);

  // Only explicit user choices write the shared preference. A frame that is
  // mounting or being restored from history must never overwrite its parent.
  const setTheme = useCallback((next) => {
    const normalized = next === 'dark' ? 'dark' : 'light';
    try { localStorage.setItem('stea_theme', normalized); }
    catch { /* local tab still works */ }
    setThemeState(normalized);
  }, []);

  useEffect(() => {
    const systemIsLight = () =>
      window.matchMedia?.('(prefers-color-scheme: light)').matches ?? false;

    const applyTheme = (isLight) => {
      const root = document.documentElement;
      root.classList.toggle('light-mode', isLight);
      root.classList.toggle('dark', !isLight);   // makes Tailwind `dark:` follow the app
      root.style.colorScheme = isLight ? 'light' : 'dark';
    };

    applyTheme(theme === 'light' || (theme === 'system' && systemIsLight()));

    if (theme === 'system') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: light)');
      const handleChange = (e) => applyTheme(e.matches);
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('stea_lang', language);
    } catch (e) {
      console.warn("localStorage not available", e);
    }
    document.documentElement.lang = language;
  }, [language]);

  const t = (key) => getTranslation(language, key);

  return (
    <SettingsContext.Provider value={{ theme, setTheme, language, setLanguage, t }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  return useContext(SettingsContext);
}
