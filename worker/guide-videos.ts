import type {Env} from './env';
import {GUIDE_CLIENTS,isGuideClient,MAX_GUIDE_BYTES,type GuideClient,type GuideVideo} from '../lib/guide-videos';
// Dedicated prefix in the existing STEA VPN guide bucket. Only three known
// objects can ever be created or read via these endpoints.
const key=(client:GuideClient)=>'tutorials/v1/'+client+'.mp4';
const mediaHeaders={'Cache-Control':'public, max-age=600','Accept-Ranges':'bytes','Content-Type':'video/mp4','X-Content-Type-Options':'nosniff','Content-Disposition':'inline'};
export async function readGuideVideos(env:Env):Promise<GuideVideo[]> {
  if(!env.GUIDE_MEDIA)return [];
  const objects=await Promise.all(GUIDE_CLIENTS.map(async c=>{const obj=await env.GUIDE_MEDIA!.head(key(c.id));return obj?{client:c.id,size:obj.size,version:obj.etag,updated_at:obj.uploaded.toISOString()}:null;}));
  return objects.filter((v):v is GuideVideo=>v!==null);
}
export async function writeGuideVideo(env:Env,client:string,request:Request):Promise<{status:number;error?:string}> {
  if(!isGuideClient(client))return {status:404,error:'Unknown client.'};
  if(!env.GUIDE_MEDIA)return {status:503,error:'Video storage is not configured.'};
  if(request.method==='DELETE'){await env.GUIDE_MEDIA.delete(key(client));return {status:200};}
  const length=Number(request.headers.get('content-length'));
  if(!Number.isSafeInteger(length)||length<12||length>MAX_GUIDE_BYTES)return {status:413,error:'Choose an MP4 video up to 40 MiB.'};
  if(request.headers.get('content-type')?.split(';')[0]!=='video/mp4')return {status:415,error:'Choose an MP4 video.'};
  // Bound request size before buffering, and check the actual container.
  const bytes=await request.arrayBuffer();
  if(bytes.byteLength!==length||bytes.byteLength>MAX_GUIDE_BYTES)return {status:413,error:'Choose an MP4 video up to 40 MiB.'};
  const header=new Uint8Array(bytes,4,4);
  if(String.fromCharCode(...header)!=='ftyp')return {status:415,error:'Choose an MP4 video.'};
  await env.GUIDE_MEDIA.put(key(client),bytes,{httpMetadata:{contentType:'video/mp4',cacheControl:'public, max-age=600'}});
  return {status:200};
}
export async function streamGuideVideo(env:Env,client:string,request:Request):Promise<Response>{
  if(!isGuideClient(client)||!env.GUIDE_MEDIA)return new Response('Not found',{status:404});
  const bucket=env.GUIDE_MEDIA;
  const head=await bucket.head(key(client));if(!head)return new Response('Not found',{status:404});
  const headers=new Headers({...mediaHeaders,ETag:head.httpEtag,'Last-Modified':head.uploaded.toUTCString()});
  let offset=0,end=head.size-1,status=200;
  const range=request.headers.get('Range');
  if(range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(range);
    const invalid=()=>{headers.set('Content-Range','bytes */'+head.size);return new Response(null,{status:416,headers})};
    if(!m||(!m[1]&&!m[2]))return invalid();
    if(!m[1]){
      const suffix=Number(m[2]);if(!Number.isSafeInteger(suffix)||suffix<=0)return invalid();
      offset=Math.max(0,head.size-suffix);
    }else{
      offset=Number(m[1]);if(!Number.isSafeInteger(offset)||offset>=head.size)return invalid();
      if(m[2]){const requested=Number(m[2]);if(!Number.isSafeInteger(requested)||requested<offset)return invalid();end=Math.min(end,requested);}
    }
    status=206;headers.set('Content-Range',`bytes ${offset}-${end}/${head.size}`);
  }
  const len=end-offset+1;headers.set('Content-Length',String(len));
  if(request.method==='HEAD')return new Response(null,{status,headers});
  const object=await bucket.get(key(client),status===206?{range:{offset,length:len}}:undefined);
  if(!object)return new Response('Not found',{status:404});
  return new Response(object.body,{status,headers});
}
