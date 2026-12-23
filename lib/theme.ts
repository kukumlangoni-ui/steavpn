export type Theme = 'light' | 'dark';
export const THEME_KEY = 'stea_theme';
export const THEME_EVENT = 'stea-theme-change';
export const DEFAULT_THEME: Theme = 'light';
export function normalizeTheme(value: unknown): Theme {
  return value === 'dark' ? 'dark' : DEFAULT_THEME;
}
export const THEME_BACKGROUND: Record<Theme,string> = { light: '#F8F6F2', dark: '#050713' };

// Classic script placed in the document head, before first paint. Avoid
// hydration/storage timing flashes, even where localStorage is unavailable.
export const THEME_BOOTSTRAP = `(function(){var t='light';try{if(localStorage.getItem('stea_theme')==='dark')t='dark'}catch(e){}var d=document.documentElement;d.setAttribute('data-theme',t);d.style.colorScheme=t;var c=t==='light'?'#F8F6F2':'#050713';d.style.backgroundColor=c;var m=document.querySelector('meta[name=theme-color]');if(m)m.content=c;})();`;
