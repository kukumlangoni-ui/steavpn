'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { DEFAULT_THEME, THEME_KEY, THEME_EVENT, THEME_BACKGROUND, normalizeTheme, type Theme } from '@/lib/theme';
type Context = { theme: Theme; setTheme: (theme: Theme)=>void };
const ThemeContext=createContext<Context|null>(null);

function applyToolbar(theme:Theme) {
 // Never detach or create React-managed head nodes. Next can update/remove
 // route metadata during SPA navigation; attributes alone are safe to sync.
 document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach(meta=>{
  if(meta.content!==THEME_BACKGROUND[theme])meta.content=THEME_BACKGROUND[theme];
 });
}
function applyTheme(theme:Theme) {
 const root=document.documentElement;
 root.dataset.theme=theme;
 root.style.colorScheme=theme;
 root.style.backgroundColor=THEME_BACKGROUND[theme];
 // Browser toolbar and installed application respect explicit choice, not OS.
 applyToolbar(theme);
}

export function ThemeProvider({children}:{children:ReactNode}) {
 const [theme,setThemeState]=useState<Theme>(DEFAULT_THEME);
 const pathname=usePathname();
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
  window.addEventListener('pageshow',sync);
  window.addEventListener('popstate',sync);
  // Some navigations replace metadata nodes asynchronously. Update content
  // after those commits rather than touching nodes or relying on pathname timing.
  const observer=new MutationObserver(()=>applyToolbar(normalizeTheme(document.documentElement.dataset.theme)));
  observer.observe(document.head,{childList:true,subtree:true,attributes:true,attributeFilter:['content']});
  return ()=>{observer.disconnect();window.removeEventListener('storage',onStorage);window.removeEventListener(THEME_EVENT,sync);window.removeEventListener('pageshow',sync);window.removeEventListener('popstate',sync);};
 },[]);
 // Next history restorations may remount cached page elements. Keep shared
 // preference authoritative after every committed pathname change.
 useEffect(()=>{
  let stored:Theme;
  try{stored=normalizeTheme(localStorage.getItem(THEME_KEY));}
  catch{stored=normalizeTheme(document.documentElement.dataset.theme);}
  applyTheme(stored);setThemeState(stored);
 },[pathname]);
 const setTheme=useCallback((requested:Theme)=>{
  const next=normalizeTheme(requested);
  try{localStorage.setItem(THEME_KEY,next);}catch{/* Current tab still works */}
  applyTheme(next);setThemeState(next);
 },[]);
 const value=useMemo(()=>({theme,setTheme}),[theme,setTheme]);
 return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
export function useTheme(){
 const context=useContext(ThemeContext);
 if(!context)throw new Error('useTheme must be used within ThemeProvider');
 return context;
}
