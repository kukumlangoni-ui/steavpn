'use client';
import {useEffect,useState} from 'react';
import {Play,ExternalLink} from 'lucide-react';
import {isGuideClient,guideMediaUrl,TUTORIAL_CHANNEL,type GuideVideo} from '@/lib/guide-videos';
import {useTranslation} from '@/lib/i18n/I18nProvider';

export default function GuideVideo({client,app}:{client:string;app:string}){
 const {locale}=useTranslation(),zh=locale==='zh-CN',tr=(en:string,cn:string)=>zh?cn:en;
 const [video,setVideo]=useState<GuideVideo|null>(null),[playing,setPlaying]=useState(false),[failed,setFailed]=useState(false);
 useEffect(()=>{if(!isGuideClient(client))return;let cancelled=false;fetch('/api/guide-videos',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{if(!cancelled){const v=d?.videos?.find((v:GuideVideo)=>v.client===client&&typeof v.version==='string'&&v.size>0);setVideo(v??null);}}).catch(()=>{});return()=>{cancelled=true};},[client]);
 if(!isGuideClient(client))return null;
 return <section id="video" className="mb-6 md:mb-8 scroll-mt-24 rounded-2xl border border-orange-400/25 bg-[#0d111c] p-4 sm:p-6" aria-label={tr('Video setup guide','视频设置指南')}>
    {video?<><h2 className="mb-2 text-lg font-bold text-white">{tr('Watch the full setup guide','观看完整设置指南')} · {app}</h2>
    <p className="mb-4 text-sm leading-6 text-white/65">{tr('Follow from your STEA VPN account to connecting in the client. The video plays directly here, without YouTube.','从 STEA VPN 账户开始，跟随视频完成客户端连接。视频可直接在此播放，无需 YouTube。')}</p>
    {playing?<video aria-label={app+' '+tr('video tutorial','视频教程')} className="aspect-video w-full rounded-xl border border-white/10 bg-black" src={guideMediaUrl(video)} controls autoPlay playsInline preload="metadata" onError={()=>setFailed(true)}/>:
    <button type="button" onClick={()=>setPlaying(true)} className="stea-guide-video-play flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-xl border border-orange-400/25 text-center">
      <span className="grid h-16 w-16 place-items-center rounded-full bg-orange-400 text-black shadow-lg"><Play size={28} fill="currentColor"/></span><span className="font-bold text-white">{tr('Play tutorial','播放教程')}</span><span className="text-xs text-white/65">{app}</span>
    </button>}
    {failed&&<p role="status" className="mt-3 text-sm text-white/65">{tr('Playback is unavailable on this connection. You can still use the written steps below.','当前网络无法播放视频。您仍然可以使用下方文字步骤。')}</p>}
    </>:<p className="text-sm font-medium text-white/70">{tr('Follow the written setup steps below. Video walkthrough coming soon.','请按照下方文字步骤操作。视频教程即将发布。')}</p>}
    <a href={TUTORIAL_CHANNEL} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-orange-300">{tr('More tutorials on our YouTube channel','在我们的 YouTube 频道观看更多教程')}<ExternalLink size={13}/></a>
  </section>
}
