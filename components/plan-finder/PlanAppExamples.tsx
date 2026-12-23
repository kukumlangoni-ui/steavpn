import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, Link2, Smartphone, ShieldCheck } from 'lucide-react';
import type { PublicPlan } from '@/lib/plan-finder';
import type { L } from './copy';

// Crop the existing first-party site artwork using SVG viewBox. No new logo
// approximations, external image calls or duplicate image downloads.
const APP_EXAMPLES = [
  { name:'TikTok', crop:'1044 86 54 65', width:29 },
  { name:'ChatGPT', crop:'878 92 53 58', width:29 },
  { name:'Instagram', crop:'45 191 124 123', width:29 },
  { name:'WhatsApp', crop:'209 190 136 126', width:29 },
  { name:'Netflix', crop:'24 96 165 53', width:48 },
  { name:'YouTube', crop:'541 199 135 106', width:32 },
] as const;
const CLIENTS = [
  { name:'Clash Plus', platform:'iPhone / iPad', zhPlatform:'iPhone / iPad', slug:'ios', img:'clash-plus' },
  { name:'FlClash', platform:'Android', zhPlatform:'安卓', slug:'android', img:'android' },
  { name:'Clash Verge Rev', platform:'Desktop', zhPlatform:'电脑', slug:'macos', img:'macos' },
] as const;

export default function PlanAppExamples({plan,locale}:{plan:PublicPlan;locale:L}){
 const tr=(en:string,zh:string)=>locale==='en'?en:zh;
 return <div className="stea-plan-apps">
   {plan.connection==='link'&&<div className="stea-plan-client-box" data-setup-clients>
    <div className="stea-plan-app-heading"><Link2 size={15}/>{tr('Receive your private setup link','获得您的私人设置链接')}</div>
    <p>{tr('Import it into one of these example VPN clients.','将链接导入以下示例 VPN 客户端之一。')}</p>
    <div className="stea-plan-clients">
     {CLIENTS.map(client=><Link href={'/guide/'+client.slug+'/'} key={client.name} target="_blank" rel="noopener noreferrer" title={tr('View '+client.name+' setup guide','查看 '+client.name+' 设置指南')} className="stea-plan-client" data-client={client.slug}>
      {client.slug==='ios'?<svg width={34} height={34} viewBox="76 63 398 384" role="img" aria-label="Clash Plus" className="stea-plan-client-icon" style={{background:'transparent'}}>
        <defs><clipPath id={'clash-plus-cat-'+plan.id} clipPathUnits="userSpaceOnUse"><path id={'clash-plus-outline-'+plan.id} d="M98 399 C109 304 123 191 145 99 Q149 78 157 80 Q168 85 195 136 Q232 124 281 137 Q301 101 320 82 Q334 72 339 91 C351 155 360 248 369 363 C395 369 410 361 407 345 Q404 335 398 329 Q388 317 398 308 Q408 299 420 307 C450 321 461 350 451 374 C438 400 401 410 366 415 L117 421 Q95 421 98 399 Z"/></clipPath></defs>
        <image href="/clients/clash-plus.webp" width="512" height="512" clipPath={'url(#clash-plus-cat-'+plan.id+')'}/><use href={'#clash-plus-outline-'+plan.id} fill="none" stroke="#14675e" strokeWidth="10" strokeLinejoin="round"/>
      </svg>:<Image src={'/clients/'+client.img+'.webp'} width={34} height={34} alt="" className="stea-plan-client-icon"/>}
      <strong>{client.name}</strong><small>{locale==='en'?client.platform:client.zhPlatform}</small><ArrowUpRight className="stea-plan-client-arrow" size={12} aria-hidden/>
     </Link>)}
    </div>
   </div>}
   {plan.connection==='app'&&<div className="stea-plan-client-box stea-plan-phone" data-app-login-example>
    <span className="stea-plan-phone-icon"><Smartphone size={26}/></span><div><div className="stea-plan-app-heading">{tr('Sign in on your supported device','在支持的设备上登录')}</div><p>{tr('Install the supported VPN app, sign in and connect. No setup link to copy.','安装支持的 VPN 应用，登录后连接。无需复制设置链接。')}</p></div>
   </div>}
   <div className="stea-plan-brand-box" data-social-examples>
    <div className="stea-plan-app-heading">{tr('Popular app examples','热门应用示例')}</div>
    <div className="stea-plan-brand-row">{APP_EXAMPLES.map(app=><span className="stea-plan-brand-icon" key={app.name} title={app.name}><svg role="img" aria-label={app.name} viewBox={app.crop} width={app.width} height={29} preserveAspectRatio="xMidYMid meet">{app.name==='TikTok'&&<defs><clipPath id={'tiktok-mark-'+plan.id} clipPathUnits="userSpaceOnUse"><path d="M1044 86H1098V113.8H1087V151H1044Z"/></clipPath></defs>}<image href="/social-optimized.png" width="1200" height="400" clipPath={app.name==='TikTok'?'url(#tiktok-mark-'+plan.id+')':undefined}/></svg></span>)}</div>
    <p>{tr('App access varies by location and service. No affiliation or access guarantee.','应用访问因地区和服务而异。不代表合作关系或保证访问。')}</p>
   </div>
   {plan.status==='manual'&&plan.connection==='link'&&<div className="stea-plan-ad-note"><ShieldCheck size={16}/><div><strong>{tr('YouTube ad filtering','YouTube 广告过滤')}</strong><p>{tr('Ask about eligible configurations before buying. Ad-free playback is not guaranteed.','购买前咨询适用配置。不保证无广告播放。')}</p></div></div>}
 </div>;
}
