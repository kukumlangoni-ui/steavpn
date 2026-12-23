export const GUIDE_CLIENTS = [
  {id:'ios',app:'Clash Plus',platform:'iPhone / iPad',zhPlatform:'iPhone / iPad'},
  {id:'android',app:'FlClash',platform:'Android',zhPlatform:'安卓'},
  {id:'macos',app:'Clash Verge Rev',platform:'Mac',zhPlatform:'Mac 电脑'},
] as const;
export type GuideClient = typeof GUIDE_CLIENTS[number]['id'];
export type GuideVideo = {client:GuideClient;size:number;version:string;updated_at:string};
export const MAX_GUIDE_BYTES=40*1024*1024;
export const TUTORIAL_CHANNEL='https://www.youtube.com/@steavpn';
export function isGuideClient(value:unknown):value is GuideClient {
  return typeof value==='string'&&GUIDE_CLIENTS.some(c=>c.id===value);
}
export function guideMediaUrl(video:GuideVideo){return '/api/guide-videos/'+video.client+'?v='+encodeURIComponent(video.version);}
