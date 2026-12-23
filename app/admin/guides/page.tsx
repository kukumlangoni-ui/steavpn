'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {Video,ExternalLink,Loader2,Check,Trash2,Upload} from 'lucide-react';
import AdminShell from '@/components/admin/AdminShell';
import {ErrorNote,NoticeNote,Field,primaryButton,ghostButton} from '@/components/admin/ui';
import {useAdminT} from '@/lib/admin/i18n';
import {GUIDE_CLIENTS,MAX_GUIDE_BYTES,TUTORIAL_CHANNEL,type GuideVideo,type GuideClient} from '@/lib/guide-videos';
import {useTranslation} from '@/lib/i18n/I18nProvider';

export default function GuideVideosAdmin(){
 const tr=useAdminT(),{locale}=useTranslation();
 const [videos,setVideos]=useState<GuideVideo[]>([]);
 const [files,setFiles]=useState<Partial<Record<GuideClient,File>>>({});
 const [loading,setLoading]=useState(true),[configured,setConfigured]=useState(false),[busy,setBusy]=useState<GuideClient|null>(null);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{let cancelled=false;(async()=>{try{const r=await fetch('/api/admin/guide-videos',{cache:'no-store',credentials:'same-origin'});const d=await r.json();if(!r.ok)throw Error(d.error||'Guide videos unavailable.');if(!cancelled){setVideos(d.videos);setConfigured(d.configured===true);}}catch(e){if(!cancelled)setError(e instanceof Error?e.message:'Guide videos unavailable.');}finally{if(!cancelled)setLoading(false);}})();return()=>{cancelled=true}},[]);
 async function save(client:GuideClient,file?:File){
  if(busy||!configured)return;setError('');setNotice('');
  if(file&&((file.type!=='video/mp4'&&!(file.type===''&&/\.mp4$/i.test(file.name)))||file.size>MAX_GUIDE_BYTES||file.size<12)){setError('Choose an MP4 video up to 40 MiB.');return;}
  setBusy(client);
  try{
   const r=await fetch('/api/admin/guide-videos/'+client,{method:file?'PUT':'DELETE',credentials:'same-origin',...(file?{headers:{'Content-Type':'video/mp4'},body:file}:{})});
   const d=await r.json();if(!r.ok)throw Error(d.error||'Guide videos unavailable.');
   setVideos(d.videos);setFiles(p=>({...p,[client]:undefined}));setNotice(file?'Guide video saved.':'Guide video removed.');
  }catch(e){setError(e instanceof Error?e.message:'Guide videos unavailable.');}finally{setBusy(null);}
 }
 return <AdminShell title={tr('Guide videos')} description={tr('Upload each of the three client walkthroughs directly to STEA VPN.')}>
   <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-400/25 bg-orange-400/[.05] p-4">
    <div><h2 className="text-sm font-bold text-white">{tr('Publish a new tutorial')}</h2><p className="mt-1 text-xs text-white/65">{tr('Upload MP4 videos up to 40 MiB each. Customers can watch directly without YouTube. Never include real subscription links, passwords or personal data in recordings.')}</p></div>
    <a className={ghostButton} href={TUTORIAL_CHANNEL} target="_blank" rel="noopener noreferrer"><Video size={16}/>{tr('YouTube channel')}<ExternalLink size={13}/></a>
   </div>
   {error&&<ErrorNote message={error}/>} {notice&&<NoticeNote message={notice}/>}
   {!loading&&!configured&&<ErrorNote message="Video storage is not configured."/>}
   {loading?<div className="p-6"><Loader2 className="animate-spin"/></div>:<div className="grid gap-4 lg:grid-cols-3">
    {GUIDE_CLIENTS.map(c=>{const live=videos.find(v=>v.client===c.id),file=files[c.id];return <section key={c.id} data-guide-slot={c.id} className="rounded-2xl border border-white/10 bg-white/[.035] p-4">
     <div className="flex items-center gap-3"><img src={'/clients/'+(c.id==='ios'?'clash-plus':c.id)+'.webp'} alt="" width="40" height="40" className="rounded-xl"/><div><h3 className="font-bold text-white">{c.app}</h3><p className="text-xs text-white/60">{locale==='zh-CN'?c.zhPlatform:c.platform}</p></div></div>
     <p className={'mt-4 flex items-center gap-1 text-xs font-semibold '+(live?'text-emerald-400':'text-white/55')}>{live&&<Check size={14}/>} {tr(live?'Video published':'No video added yet')}{live?' · '+(live.size/1024/1024).toFixed(1)+' MB':''}</p>
     <div className="mt-4"><Field label={tr('MP4 video file')}><input type="file" accept="video/mp4,.mp4" disabled={!configured||!!busy} onChange={e=>{setFiles(p=>({...p,[c.id]:e.target.files?.[0]}));setError('');}} className="block w-full text-xs text-white/75 file:mr-2 file:cursor-pointer file:rounded-lg file:border-0 file:bg-orange-400/15 file:px-3 file:py-2 file:text-orange-200"/></Field></div>
     {file&&<p className="mt-2 break-all text-xs text-white/65">{file.name} · {(file.size/1024/1024).toFixed(1)} MB</p>}
     <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" disabled={!configured||!!busy||!file} className={primaryButton} onClick={()=>{if(file&&(!live||window.confirm(tr('Replace the current public video?'))))void save(c.id,file)}}>{busy===c.id?<Loader2 size={14} className="animate-spin"/>:<Upload size={14}/>} {tr('Upload video')}</button>
      {live&&<button type="button" disabled={!!busy} className={ghostButton} onClick={()=>{if(window.confirm(tr('Remove this video from the public guide?')))void save(c.id)}}><Trash2 size={14}/>{tr('Remove video')}</button>}
     </div>
     {live&&<p className="mt-3 text-xs text-white/55"><Link href={'/guide/'+c.id+'/#video'} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-orange-300">{tr('View public guide')}<ExternalLink size={12}/></Link></p>}
    </section>})}
   </div>}
 </AdminShell>
}
