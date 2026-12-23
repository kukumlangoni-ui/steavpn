'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, CheckCircle2, Database, Globe2, Infinity as InfinityIcon, Link2, MonitorSmartphone, ShieldCheck, Smartphone, Wallet, Clock3 } from 'lucide-react';
import DownloadBanner from '@/components/DownloadBanner';
import PremiumGlobeHero from '@/components/plan-finder/GlobeHero';
import PlanFinder, {purposeIcons} from '@/components/plan-finder/PlanFinder';
import { COPY,journeyCopy,purposeLabels } from '@/components/plan-finder/copy';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { PURPOSES,type Preferences } from '@/lib/plan-finder';

export default function HomePage() {
 const {locale}=useTranslation(); const t=COPY[locale];
 const router=useRouter(),j=journeyCopy[locale];
 const go=(p:Preferences)=>{try{sessionStorage.setItem('stea-plan-finder',JSON.stringify(p));}catch{}router.push('/pricing/?match=1');};
 const categories=[
  {Icon:Link2,title:locale==='zh-CN'?'VPN 设置链接':'VPN with setup link',description:locale==='zh-CN'?'安装兼容 VPN 应用，粘贴私人设置链接后连接。现有套餐人工交付。':'Install a compatible VPN app, paste your private setup link and connect. Current plans are manually delivered.',current:true},
  {Icon:Smartphone,title:locale==='zh-CN'?'安卓应用 · 一个月':'Android App · 1 Month',description:locale==='zh-CN'?'安装安卓应用，登录后点击连接。付款前咨询价格和有效期。':'Install the Android app, sign in, then connect. Ask us to confirm price and validity before payment.',current:false,inquiry:true},
  {Icon:InfinityIcon,title:t.unlimited,description:locale==='zh-CN'?'计划在选定套餐有效期内不限流量，尚未出售。':'No data limit during the selected plan period. Planned, not yet on sale.',current:false},
  {Icon:Wallet,title:t.oneTime,description:locale==='zh-CN'?'一次性购买流量，有效期以确认的套餐为准。':'Buy data once, with validity confirmed for the selected plan.',current:true},
 ];
 return <div className="overflow-hidden bg-[#090b12] text-white">
  <PremiumGlobeHero/>
  <section className="relative isolate overflow-hidden border-b border-white/10">
   <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_12%_30%,rgba(232,138,30,0.13),transparent_50%),radial-gradient(ellipse_at_90%_70%,rgba(34,65,122,0.22),transparent_50%)]"/>
   <div className="relative mx-auto grid max-w-7xl items-center gap-8 px-4 pb-10 pt-10 sm:px-7 sm:pb-16 sm:pt-16 lg:grid-cols-[.95fr_1fr] lg:gap-14 lg:py-20">
    <div className="relative min-w-0">
     <div className="inline-flex items-center gap-2 rounded-full border border-orange-300/25 bg-orange-300/[0.07] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[.16em] text-orange-200"><Globe2 size={14}/>{t.kicker}</div>
     <h2 className="mt-6 whitespace-pre-line text-[clamp(2rem,4.3vw,3.75rem)] font-black leading-[.98] tracking-[-.055em] text-white">{t.homeTitle.split('\n')[0]}<br/><span className="bg-gradient-to-r from-[#ffb74d] via-[#ff943d] to-[#e9792d] bg-clip-text text-transparent">{t.homeTitle.split('\n')[1]}</span></h2>
     <p className="mt-4 max-w-xl text-sm leading-7 text-white/75 sm:text-lg">{t.homeText}</p>
     <div className="mt-6 flex flex-wrap gap-3"><Link href="/pricing/" className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-white/20 bg-white/[0.045] px-5 py-3 text-sm font-semibold text-white hover:bg-white/10">{t.browse}</Link></div>
     <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-white/65"><span className="inline-flex items-center gap-2"><CheckCircle2 size={15} className="text-emerald-300"/>{t.confirmed}</span><span className="inline-flex items-center gap-2"><ShieldCheck size={15} className="text-orange-300"/>{t.noHidden}</span></div>
     <div aria-hidden className="pointer-events-none relative mt-4 hidden h-[248px] max-w-[320px] items-center justify-start lg:flex"><div className="absolute inset-0 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(232,138,30,0.18),transparent_68%)]"/><div className="relative h-full w-full" style={{backgroundImage:'url(/earth-optimized.png)',backgroundSize:'contain',backgroundRepeat:'no-repeat',backgroundPosition:'left center'}}/></div>
    </div>
    <PlanFinder locale={locale} onComplete={go}/>
   </div>
   <div className="relative mx-auto max-w-7xl border-t border-white/10 px-4 pb-6 pt-4 text-center sm:px-7 sm:pb-8 sm:pt-5">
    <p className="text-[10px] font-bold uppercase tracking-[.18em] text-white/65">{locale==='zh-CN'?'常见应用示例':'Familiar apps, wherever your day takes you'}</p>
    <img src="/social-optimized.png" alt={locale==='zh-CN'?'Netflix、Disney+、Prime Video、Max、Hulu、ChatGPT、TikTok、Instagram、WhatsApp、Google、YouTube、Spotify、Snapchat、SonaChat':'Netflix, Disney+, Prime Video, Max, Hulu, ChatGPT, TikTok, Instagram, WhatsApp, Google, YouTube, Spotify, Snapchat, SonaChat'} loading="lazy" decoding="async" className="stea-hero-app-icons mt-1 h-auto max-w-full object-contain"/>
    <p className="text-[10px] leading-4 text-white/60">{locale==='zh-CN'?'图标仅为应用示例，不代表合作关系或保证访问。':'Illustrative app icons; no affiliation or access guarantee.'}</p>
   </div>
  </section>
  <section className="mx-auto max-w-7xl px-4 py-8 sm:px-7 sm:py-12">
   <h2 className="text-xl font-bold text-white sm:text-3xl">{j.shortcuts}</h2><p className="mt-2 text-sm text-white/65">{j.shortcutDesc}</p>
   <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{PURPOSES.map(p=>{const I=purposeIcons[p];return <Link key={p} href={`/pricing/?use=${p}`} className="group flex min-w-0 flex-col rounded-2xl border border-white/10 bg-[#11141c] p-4 hover:border-orange-300/40 focus-visible:outline focus-visible:outline-orange-300"><I size={22} className="mb-3 text-orange-300"/><strong className="text-sm text-white">{purposeLabels[p][locale].title}</strong><span className="mt-1 text-xs leading-5 text-white/65">{purposeLabels[p][locale].desc}</span><span className="mt-3 flex items-center gap-1 text-xs font-semibold text-orange-200">{j.open}<ArrowRight size={13}/></span></Link>})}</div>
  </section>
  <section className="mx-auto max-w-7xl px-4 pb-14 pt-6 sm:px-7 sm:pb-20">
   <div className="max-w-2xl"><p className="text-xs font-bold uppercase tracking-[.18em] text-orange-300">{t.explore}</p><h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl text-white">{t.newIntro}</h2><p className="mt-3 text-sm leading-6 text-white/65 sm:text-base">{t.newDesc}</p></div>
   <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{categories.map(({Icon,title,description,current,inquiry})=><article key={title} className="rounded-2xl border border-white/10 bg-[#11141c] p-5"><div className="flex items-center justify-between gap-2"><span className="grid h-11 w-11 place-items-center rounded-xl border border-orange-300/20 bg-orange-300/[.08] text-orange-200"><Icon size={22}/></span><span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${current?'border-emerald-300/20 text-emerald-200':'border-white/15 text-white/70'}`}>{inquiry?(locale==='en'?'Request details':'咨询详情'):current?t.manual:t.coming}</span></div><h3 className="mt-4 text-lg font-bold text-white">{title}</h3><p className="mt-2 text-sm leading-6 text-white/65">{description}</p><Link href={inquiry?"/pricing/?plan=android-app-monthly":"/pricing/"} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-orange-200 hover:text-white">{t.detailsLink}<ArrowRight size={14}/></Link></article>)}</div>
   <div className="mt-6 grid gap-4 rounded-2xl border border-white/10 bg-[#10131b] p-5 sm:grid-cols-3 sm:p-6">
    {[[MonitorSmartphone,t.allDevices,t.deviceNote],[Clock3,t.duration,t.durationNote],[Database,t.allowance,t.dataNote]].map(([Icon,title,desc])=>{const I=Icon as typeof MonitorSmartphone;return <div className="flex gap-3" key={String(title)}><I size={22} className="mt-0.5 shrink-0 text-orange-300"/><div><h3 className="text-sm font-bold text-white">{String(title)}</h3><p className="mt-1 text-xs leading-5 text-white/65">{String(desc)}</p></div></div>;})}
   </div>
  </section>
  <section className="border-t border-white/10 bg-[#10131a]"><div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-5 px-4 py-10 sm:px-7"><div><h2 className="text-xl font-bold text-white">{t.help}</h2><p className="mt-2 max-w-xl text-sm leading-6 text-white/70">{t.helpText}</p></div><Link href="/support/" className="inline-flex items-center gap-2 rounded-xl border border-orange-300/30 px-5 py-3 font-semibold text-orange-200 hover:bg-orange-300/10">{t.support}<ArrowRight size={16}/></Link></div></section>
  <DownloadBanner/>
 </div>;
}
