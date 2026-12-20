#!/usr/bin/env node
'use strict';
/**
 * STEA VPN — Google Cloud REST helper.
 *
 * Reuses Firebase CLI refresh tokens (stored in ~/.config/configstore/firebase-tools.json)
 * so we can operate Cloud SQL, Cloud Run, Secret Manager, and Artifact Registry
 * APIs without downloading the 200 MB gcloud CLI.
 *
 * Usage:
 *   node scripts/gcp.js <command> [args...]
 *
 * Commands:
 *   token                              print current access token (masked length)
 *   get    PATH                        GET a GCP REST resource
 *   post   PATH <JSON|filename>        POST JSON body
 *   delete PATH                        DELETE a resource
 *   list-services                      list all services enabled in project
 *   enable-service <service>           enable a Google API
 *   project                            describe project steavpn-505519
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const zlib = require('zlib');

const PROJECT = process.env.STEA_GCP_PROJECT || 'steavpn';
const REGION = process.env.STEA_GCP_REGION || 'us-central1';
const ZONE = process.env.STEA_GCP_ZONE || 'us-central1-a';

const FIREBASE_OAUTH_CLIENT_ID = '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com';
// Firebase CLI's bundled OAuth client secret — this is a well-known, non-sensitive value
// embedded in every firebase-tools installation; used only to trade refresh tokens for access tokens.
const FIREBASE_OAUTH_CLIENT_SECRET = 'j9iVZfS8kkCEFUPaAeJV0sAi';

const TOKEN_CACHE_PATH = path.join(os.tmpdir(), 'stea-gcp-token.json');

function readFirebaseTokens() {
  const storePath = path.join(os.homedir(), '.config/configstore/firebase-tools.json');
  if (!fs.existsSync(storePath)) throw new Error('Firebase not logged in. Run `npx firebase login --interactive`.');
  const f = JSON.parse(fs.readFileSync(storePath, 'utf8'));
  if (!f.tokens || !f.tokens.refresh_token) throw new Error('Firebase tokens missing; re-login.');
  return f.tokens;
}

function request(method, host, pathname, opts = {}) {
  return new Promise((resolve, reject) => {
    const headers = opts.headers || {};
    const qs = opts.query ? ('?' + new URLSearchParams(opts.query).toString()) : '';
    let body = null;
    if (opts.body != null) {
      if (typeof opts.body === 'object') {
        body = JSON.stringify(opts.body);
        headers['Content-Type'] = 'application/json';
      } else {
        body = opts.body;
      }
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const req = https.request({
      method, host,
      path: pathname + qs,
      headers, timeout: opts.timeout || 60000,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let data = Buffer.concat(chunks);
        if (res.headers['content-encoding'] === 'gzip') data = zlib.gunzipSync(data);
        const text = data.toString('utf8');
        let json = text;
        try { if (text && /json/.test(res.headers['content-type'] || '')) json = JSON.parse(text); } catch (_) {}
        resolve({ statusCode: res.statusCode, headers: res.headers, body: json, raw: text });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function getAccessToken() {
  // Prefer the currently authenticated gcloud CLI identity.
  //
  // This deployment tooling manages Google Cloud resources, so using the
  // active gcloud account avoids accidentally reusing an unrelated/stale
  // Firebase CLI refresh token.
  try {
    const { spawnSync } = require('node:child_process');

    const proc = spawnSync(
      'gcloud',
      ['auth', 'print-access-token'],
      {
        encoding: 'utf8',
        timeout: 30000,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    const token = String(proc.stdout || '').trim();

    if (proc.status === 0 && token.length > 40) {
      return token;
    }

    const errText = String(proc.stderr || '').trim();
    if (errText) {
      console.warn('[gcp auth] gcloud token unavailable, falling back to Firebase CLI auth:', errText.slice(0, 200));
    }
  } catch (err) {
    console.warn('[gcp auth] gcloud auth failed, falling back to Firebase CLI auth:', err?.message || String(err));
  }

  // Legacy fallback: Firebase CLI OAuth refresh token.
  if (fs.existsSync(TOKEN_CACHE_PATH)) {
    try {
      const cached = JSON.parse(fs.readFileSync(TOKEN_CACHE_PATH, 'utf8'));

      if (
        cached.access_token &&
        cached.expires_at &&
        cached.expires_at > Date.now() + 30_000
      ) {
        return cached.access_token;
      }
    } catch (_) {
      // Ignore corrupt cache.
    }
  }

  const tokens = readFirebaseTokens();

  const params = new URLSearchParams({
    client_id: FIREBASE_OAUTH_CLIENT_ID,
    client_secret: FIREBASE_OAUTH_CLIENT_SECRET,
    grant_type: 'refresh_token',
    refresh_token: tokens.refresh_token,
  });

  const res = await request(
    'POST',
    'oauth2.googleapis.com',
    '/token',
    {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
      timeout: 30000,
    }
  );

  if (res.statusCode !== 200) {
    throw new Error('OAuth refresh failed: ' + res.raw);
  }

  const body = res.body;

  const cache = {
    access_token: body.access_token,
    expires_at: Date.now() + Number(body.expires_in || 3600) * 1000,
    scopes: body.scope,
  };

  try {
    fs.writeFileSync(
      TOKEN_CACHE_PATH,
      JSON.stringify(cache),
      { mode: 0o600 }
    );
  } catch (_) {}

  return cache.access_token;
}

async function api(method, service, apiPath, body, _retriesLeft = 3) {
  const token = await getAccessToken();
  const fullPath = '/' + apiPath.replace(/^\/+/, '');
  try {
    return await request(method, `${service}.googleapis.com`, fullPath, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      body,
      timeout: 120_000,
    });
  } catch (err) {
    // Retry network-level failures (socket hang up, ECONNRESET, ETIMEDOUT, etc.)
    const msg = String(err && err.message || err);
    if (_retriesLeft > 0 && /socket hang up|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|getaddrinfo|read ECONN/i.test(msg)) {
      const sleepMs = 1500 * Math.pow(2, 3 - _retriesLeft);
      process.stderr.write('[gcp retry ' + (4 - _retriesLeft) + ' after ' + sleepMs + 'ms] ' + msg.slice(0, 80) + '\n');
      await new Promise(r => setTimeout(r, sleepMs));
      return api(method, service, apiPath, body, _retriesLeft - 1);
    }
    throw err;
  }
}

// ---- operationWait robust implementation (auto-detect host) ----
async function waitOp(opNameOrUrl) {
  // opNameOrUrl can be a relative like "projects/X/operations/Y" or absolute "projects/X/locations/Y/operations/Z"
  const s = String(opNameOrUrl).replace(/^https?:\/\/[^/]+\//, '');
  // Infer host from the service appearing in path:
  let host, path;
  if (/\/locations\/[^\/]+\/operations\//.test(s) && s.startsWith('projects/') && !s.includes('sql/')) {
    // Cloud Run v2 long-running operations.
    // Run v2 Operations endpoint: GET https://run.googleapis.com/v2/{name=projects/*/locations/*/operations/*}
    host = 'run.googleapis.com';
    path = '/v2/' + s;
  } else if (/sqladmin/.test(s) || s.includes('instances')) {
    host = 'sqladmin.googleapis.com';
    path = '/v1/' + s;
  } else if (/secret|secrets/.test(s)) {
    host = 'secretmanager.googleapis.com';
    path = '/v1/' + s;
  } else {
    host = 'www.googleapis.com';
    path = '/' + s;
  }
  const t0 = Date.now();
  while (Date.now() - t0 < 20 * 60 * 1000) {
    const token = await getAccessToken();
    const res = await request('GET', host, path, { headers: { Authorization: `Bearer ${token}` } });
    const b = typeof res.body === 'object' && res.body || {};
    if (res.statusCode === 200 && (b.done === true || b.status === 'DONE' || (res.statusCode === 200 && typeof b.done === 'undefined' && typeof b.status === 'undefined' && b.name && !b.metadata))) {
      // sqladmin has 'status:DONE'; run has 'done:true'; some endpoints return the resource itself (no operation wrapper)
      if (b.error) console.error('\n[waitOp] operation error:', JSON.stringify(b.error));
      return res;
    }
    process.stdout.write('.');
    await new Promise(r => setTimeout(r, 5000));
  }
  throw new Error('waitOp timeout');
}

// ---- CLI entry ----
async function main(argv) {
  const sub = argv[2] || 'token';
  if (sub === 'token') {
    const t = await getAccessToken();
    console.log('Bearer ' + t.slice(0, 12) + '... (len=' + t.length + ', cache=' + TOKEN_CACHE_PATH + ')');
    return;
  }
  if (sub === 'project') {
    console.log((await api('GET', 'cloudresourcemanager', `/v3/projects/${PROJECT}`)).body);
    return;
  }
  if (sub === 'list-services') {
    const r = await api('GET', 'serviceusage', `/v1/projects/${PROJECT}/services`, { query: { filter: 'state:ENABLED', pageSize: 200 } });
    const list = Array.isArray(r.body?.services) ? r.body.services.map(s => s.config?.name || s.name) : [];
    console.log(list.sort().join('\n'));
    return;
  }
  if (sub === 'enable-service') {
    const name = argv[3];
    if (!name) throw new Error('usage: enable-service <service-api-name>');
    // e.g. run.googleapis.com or sqladmin.googleapis.com — serviceusage accepts both short 'run' and full
    const r = await api('POST', 'serviceusage', `/v1/projects/${PROJECT}/services/${encodeURIComponent(name)}:enable`, {});
    console.log(JSON.stringify({ statusCode: r.statusCode, name: r.body?.name, body: Object.keys(r.body || {}) }, null, 2));
    if (r.body?.name) {
      console.log('Enabling...');
      await waitOp(r.body.name);
      console.log('enabled OK');
    }
    return;
  }
  if (sub === 'get') {
    const r = await api('GET', argv[3]?.split('/')[0] || 'www', argv.slice(4).join('/'));
    console.log('HTTP', r.statusCode);
    console.log(typeof r.body === 'string' ? r.body : JSON.stringify(r.body, null, 2));
    return;
  }
  if (sub === 'post') {
    const svc = argv[3];
    const p = argv.slice(4, -1).join('/');
    const bodyArg = argv[argv.length - 1];
    let body;
    if (bodyArg && fs.existsSync(bodyArg)) body = JSON.parse(fs.readFileSync(bodyArg, 'utf8'));
    else body = bodyArg ? JSON.parse(bodyArg) : {};
    const r = await api('POST', svc, p, body);
    console.log('HTTP', r.statusCode);
    console.log(typeof r.body === 'string' ? r.body : JSON.stringify(r.body, null, 2));
    return;
  }
  if (sub === 'delete') {
    const svc = argv[3];
    const p = argv.slice(4).join('/');
    const r = await api('DELETE', svc, p);
    console.log('HTTP', r.statusCode);
    console.log(typeof r.body === 'string' ? r.body : JSON.stringify(r.body, null, 2));
    return;
  }
  console.error('unknown command:', sub);
  console.error('valid: token | project | list-services | enable-service | get | post | delete');
  process.exit(2);
}

if (require.main === module) {
  main(process.argv).catch(e => { console.error('gcp.js:', e.message); process.exit(1); });
}

module.exports = { api, getAccessToken, waitOp, PROJECT, REGION, ZONE };
