const https = require('https');
const http = require('http');

function getPage(url, redirects = 0) {
  return new Promise((resolve) => {
    if (redirects > 5) resolve({ error: 'TOO_MANY_REDIRECTS' });
    const protocol = url.startsWith('https') ? https : http;
    protocol.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const loc = res.headers.location;
        const newUrl = loc.startsWith('http') ? loc : new URL(loc, url).href;
        resolve(getPage(newUrl, redirects + 1));
      } else {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({ code: res.statusCode, body: data, headers: res.headers, url }));
      }
    }).on('error', e => resolve({ error: e.message }));
  });
}

(async () => {
  const BASE = 'https://steavpn.web.app';
  const pages = ['/', '/features', '/servers', '/pricing', '/download', '/guide', '/faq', '/support', '/login', '/register'];
  
  console.log('=== LIVE PRODUCTION QA ===');
  console.log('URL: ' + BASE);
  console.log('');
  
  let allOk = true;
  for (const p of pages) {
    const r = await getPage(BASE + p);
    if (r.error) {
      console.log('ERR  → ' + p + ' : ' + r.error);
      allOk = false;
    } else {
      const hasStea = r.body.includes('STEA');
      const hasLogo = r.body.includes('stea-logo') || r.body.includes('stea-brand') || r.body.includes('SteaMark');
      const hasShieldCheck = r.body.includes('ShieldCheck');
      const hasViewport = r.body.includes('viewport');
      const status = r.code === 200 ? 'OK' : 'WARN(' + r.code + ')';
      const flags = [];
      if (!hasStea) flags.push('NO_STEA');
      if (!hasLogo) flags.push('NO_LOGO');
      if (hasShieldCheck) flags.push('HAS_SHIELDCHECK');
      if (!hasViewport) flags.push('NO_VIEWPORT');
      if (flags.length > 0) allOk = false;
      console.log(status.padEnd(6) + ' -> ' + p + ' | STEA=' + hasStea + ' Logo=' + hasLogo + ' ShieldCheck=' + hasShieldCheck + ' Viewport=' + hasViewport + (flags.length ? ' [' + flags.join(',') + ']' : ''));
    }
  }
  
  console.log('');
  console.log('Result: ' + (allOk ? 'ALL PASS' : 'ISSUES FOUND'));
  
  console.log('\n=== Asset Check ===');
  const assetPaths = [
    '/favicon.ico',
    '/apple-touch-icon.png',
    '/icon-192.png',
    '/icon-512.png',
    '/branding/stea-logo-original.png',
  ];
  for (const p of assetPaths) {
    const r = await getPage(BASE + p);
    if (r.error) {
      console.log('ERR  -> ' + p + ' : ' + r.error);
    } else {
      console.log(r.code + ' -> ' + p + ' (' + ((r.headers['content-length'] || 0) / 1024).toFixed(1) + 'KB)');
    }
  }
  
  console.log('\n=== JS Chunks Check ===');
  const home = await getPage(BASE + '/');
  if (home.body) {
    const chunkMatches = home.body.match(/_next\/static\/chunks\/[^"']+/g) || [];
    console.log('JS chunks referenced: ' + chunkMatches.length);
    if (chunkMatches.length > 0) {
      const chunkUrl = BASE + '/' + chunkMatches[0];
      const cr = await getPage(chunkUrl);
      console.log('First chunk: ' + (cr.code || 'ERR') + ' ' + chunkMatches[0].substring(0, 60));
    }
  }

  console.log('\n=== Response Headers ===');
  const r2 = await getPage(BASE + '/');
  if (r2.headers) {
    const cache = r2.headers['cache-control'] || 'not set';
    console.log('Cache-Control: ' + cache);
    console.log('Content-Type: ' + (r2.headers['content-type'] || 'not set'));
  }
})();
