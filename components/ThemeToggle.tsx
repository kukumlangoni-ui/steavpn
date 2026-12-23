'use client';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from './ThemeProvider';
import { useTranslation } from '@/lib/i18n/I18nProvider';

export default function ThemeToggle({className=''}:{className?:string}) {
 const {theme,setTheme}=useTheme();
 const {locale}=useTranslation();
 const zh=locale==='zh-CN';
 const dark=theme==='dark';
 const label=dark?(zh?'切换到浅色主题':'Switch to light theme'):(zh?'切换到深色主题':'Switch to dark theme');
 return <button type="button" aria-label={label} title={label} aria-pressed={dark} onClick={()=>setTheme(dark?'light':'dark')}
  className={'stea-theme-toggle flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.07] text-white transition hover:border-stea-primary/40 hover:bg-white/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stea-primary '+className}>
  {/* The displayed icon follows the root on the very first painted frame. */}
  <Sun size={18} aria-hidden className="stea-theme-icon-light" />
  <Moon size={18} aria-hidden className="stea-theme-icon-dark" />
 </button>;
}
