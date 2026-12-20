'use strict';
const https = require('node:https');
const { api, PROJECT } = require('./gcp.js');

const SERVICE_URL = process.env.MASTER_URL || 'https://stea-master-api-2c5qgachpa-uc.a.run.app';

function httpsJson({ method, url, headers, body, timeoutMs = 20000 }) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const postBody = body ? JSON.stringify(body) : null;
    const req = https.request({
      method, hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(postBody ? { 'Content-Length': Buffer.byteLength(postBody) } : {}),
        ...(headers || {}),
      },
      timeout: timeoutMs,
    }, (res) => {
      const setCookie = (res.headers['set-cookie'] || []).join('\n');
      let d = '';
      res.on('data', c => (d += c));
      res.on('end', () => {
        try { resolve({ statusCode: res.statusCode, body: JSON.parse(d || '{}'), setCookie }); }
        catch { resolve({ statusCode: res.statusCode, raw: d, setCookie }); }
      });
    });
    req.on('error', reject);
    if (postBody) req.write(postBody);
    req.end();
  });
}

async function secretVersionValue(secretName) {
  const r = await api('GET', 'secretmanager', `v1/projects/${PROJECT}/secrets/${secretName}/versions/latest:access`);
  if (r.statusCode !== 200) throw new Error('secret ' + secretName + ' HTTP ' + r.statusCode);
  const data = r.body?.payload?.data;
  if (!data) throw new Error('secret ' + secretName + ' no payload.data');
  return Buffer.from(data, 'base64').toString('utf8').replace(/[\r\n]+$/, '');
}

(async () => {
  const [email, password] = await Promise.all([
    process.env.ADMIN_BOOTSTRAP_EMAIL || secretVersionValue('steavpn-admin-bootstrap-email'),
    process.env.ADMIN_BOOTSTRAP_PASSWORD || secretVersionValue('steavpn-admin-bootstrap-password'),
  ]);
  const login = await httpsJson({
    method: 'POST',
    url: SERVICE_URL.replace(/\/$/, '') + '/api/auth/admin/login',
    body: { email, password },
  });
  if (login.statusCode !== 200) throw new Error('login HTTP ' + login.statusCode);
  const cookie = (login.setCookie.split('\n').find(s => /^__session=/.test(s)) || '').split(';')[0];
  if (!cookie) throw new Error('missing session cookie');

  const res = await httpsJson({
    method: 'GET',
    url: SERVICE_URL.replace(/\/$/, '') + '/api/admin/servers',
    headers: { Cookie: cookie },
  });
  console.log('Servers list HTTP', res.statusCode);
  console.log(JSON.stringify(res.body, null, 2));
})().catch(err => {
  console.error(err);
  process.exit(1);
});
