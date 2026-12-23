'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { DEFAULT_THEME, THEME_KEY, THEME_EVENT, THEME_BACKGROUND, normalizeTheme, type Theme } from '@/lib/theme';
type Context = { theme: Theme; setTheme: (theme: Theme)=>void };
const ThemeContext=createContext<Context|null>(null);

function applyTheme(theme:Theme) {
 const root=document.documentElement;
 root.dataset.theme=theme;
 root.style.colorScheme=theme;
 root.style.backgroundColor=THEME_BACKGROUND[theme];
 // Browser toolbar and installed application respect explicit choice, not OS.
 document.querySelectorAll('meta[name="theme-color"]').forEach(tag=>tag.remove());
 const meta=document.createElement('meta');
 meta.name='theme-color';meta.content=THEME_BACKGROUND[theme];document.head.appendChild(meta);
}

export function ThemeProvider({children}:{children:ReactNode}) {
 const [theme,setThemeState]=useState<Theme>(DEFAULT_THEME);
 useEffect(()=>{
  // Bootstrap already applied the persisted choice before React hydration.
  const read=()=>{
   try { return normalizeTheme(localStorage.getItem(THEME_KEY)); }
   catch { return normalizeTheme(document.documentElement.dataset.theme); }
  };
  const sync=()=>{const next=read();applyTheme(next);setThemeState(next);};
  sync();
  // Cross-tab and same-origin Websites frame both follow one preference.
  const onStorage=(event:StorageEvent)=>{if(event.key===THEME_KEY||event.key===null)sync();};
  window.addEventListener('storage',onStorage);
  window.addEventListener(THEME_EVENT,sync);
  return ()=>{window.removeEventListener('storage',onStorage);window.removeEventListener(THEME_EVENT,sync);};
 },[]);
 const setTheme=useCallback((requested:Theme)=>{
  const next=normalizeTheme(requested);
  applyTheme(next);setThemeState(next);
  try{localStorage.setItem(THEME_KEY,next);}catch{/* Current tab still works */}
 },[]);
 const value=useMemo(()=>({theme,setTheme}),[theme,setTheme]);
 return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
export function useTheme(){
 const context=useContext(ThemeContext);
 if(!context)throw new Error('useTheme must be used within ThemeProvider');
 return context;
}
