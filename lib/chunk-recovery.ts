// Installed ahead of all exported Next script/style tags by build-offline-sw.
// Only reload after evidence of a same-origin hashed chunk failure.
export const CHUNK_RECOVERY_BOOTSTRAP = String.raw`(function(){
 var script=document.currentScript, build=script&&script.getAttribute('data-build');
 if(!build||window.__steaRecoverChunk)return;
 var dirty=false,scheduled=false,initial=true;
 window.addEventListener('load',function(){initial=false;},{once:true});
 function validAsset(raw){
  try{var u=new URL(raw,location.href);return u.origin===location.origin&&/^\/_next\/static\/(?:chunks\/[^?#]*[a-f0-9]{8,}\.js|css\/[a-f0-9]{8,}\.css)$/i.test(u.pathname);}catch(e){return false;}
 }
 function safeRoute(){
  // A payment/status view must never be refreshed automatically.
  return !/^\/(?:checkout|success)(?:\/|$)/.test(location.pathname);
 }
 function recover(raw){
  if(scheduled||dirty||navigator.onLine===false||!safeRoute()||!validAsset(raw))return false;
  var pathname=location.pathname.replace(/\/+$/,'')||'/';
  var key='stea-chunk-retry:'+build+':'+pathname;
  try{if(sessionStorage.getItem(key))return false;}catch(e){return false;}
  scheduled=true;
  setTimeout(function(){
   if(dirty||navigator.onLine===false||!safeRoute()||(location.pathname.replace(/\/+$/,'')||'/')!==pathname){scheduled=false;return;}
   try{if(sessionStorage.getItem(key)){scheduled=false;return;}sessionStorage.setItem(key,'1');}
   catch(e){scheduled=false;return;}
   location.reload();
  },900);
  return true;
 }
 function recoverError(err){
  if(!err)return false;
  var message=String(err.message||err);
  if(err.name!=='ChunkLoadError'&&err.code!=='CSS_CHUNK_LOAD_FAILED'&&!/\b(?:Loading (?:CSS )?chunk [\w-]+ failed|ChunkLoadError)\b/i.test(message))return false;
  var match=message.match(/(?:https?:\/\/[^\s)]+|\/_next\/static\/[^\s)]+)/i);
  return recover(err.request||(match&&match[0]));
 }
 window.__steaRecoverChunk=recoverError;
 // Do not reload after a user edits a form, starts a button action or submits
 // anything; only ordinary navigation links may remain automatically recoverable.
 ['input','change','submit'].forEach(function(type){window.addEventListener(type,function(e){if(e.isTrusted)dirty=true;},true);});
 window.addEventListener('click',function(e){if(e.isTrusted&&e.target&&e.target.closest&&e.target.closest('button,[role=button],input,textarea,select'))dirty=true;},true);
 window.addEventListener('error',function(e){
  var t=e.target;
  if(t&&t.tagName==='SCRIPT'&&t.src){if(initial)recover(t.src);return;}
  if(t&&t.tagName==='LINK'&&t.rel==='stylesheet'&&t.href){if(initial)recover(t.href);return;}
  recoverError(e.error);
 },true);
 window.addEventListener('unhandledrejection',function(e){recoverError(e.reason);});
})();`;
