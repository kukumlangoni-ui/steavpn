'use client';
import {useTranslation} from '@/lib/i18n/I18nProvider';
export default function LanguageToggle(){
 const {locale,setLocale}=useTranslation();
 return <div role="group" aria-label={locale==='zh-CN'?'语言':'Language'} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] p-1">
 <button type="button" aria-pressed={locale==='en'} onClick={()=>setLocale('en')} className={`rounded-md px-2 py-1 text-xs font-bold ${locale==='en'?'bg-orange-400 text-black':'text-white/75'}`}>EN</button>
 <button type="button" aria-pressed={locale==='zh-CN'} onClick={()=>setLocale('zh-CN')} className={`rounded-md px-2 py-1 text-xs font-bold ${locale==='zh-CN'?'bg-orange-400 text-black':'text-white/75'}`}>中文</button>
 </div>;
}
