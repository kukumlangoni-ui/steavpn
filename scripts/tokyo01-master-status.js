#!/usr/bin/env node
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

  const [servers, settings] = await Promise.all([
    httpsJson({ method: 'GET', url: SERVICE_URL.replace(/\/$/, '') + '/api/admin/servers', headers: { Cookie: cookie } }),
    httpsJson({ method: 'GET', url: SERVICE_URL.replace(/\/$/, '') + '/api/admin/vpn/settings', headers: { Cookie: cookie } }),
  ]);
  if (servers.statusCode !== 200) throw new Error('servers HTTP ' + servers.statusCode);
  if (settings.statusCode !== 200) throw new Error('settings HTTP ' + settings.statusCode);

  const rows = Array.isArray(servers.body) ? servers.body : [];
  const tokyo = rows.find(r => String(r.code || '').toUpperCase() === 'TOKYO-01') || null;
  const usa = rows.find(r => String(r.code || '').toUpperCase() === 'USA-01') || null;
  const engine = tokyo?.engine || {};
  console.log(JSON.stringify({
    tokyo: tokyo ? {
      id: tokyo.id,
      code: tokyo.code,
      provider: tokyo.provider,
      publicHostname: tokyo.public_hostname || tokyo.publicHostname,
      wireguardPort: tokyo.wireguard_port || tokyo.wireguardPort,
      status: tokyo.status,
      environment: tokyo.environment,
      provisioningEnabled: Boolean(tokyo.provisioning_enabled ?? tokyo.provisioningEnabled),
      lastHeartbeat: tokyo.last_heartbeat_at || tokyo.lastHeartbeatAt || null,
      agentVersion: tokyo.agent_version || tokyo.agentVersion || null,
      engine: {
        executionMode: engine.executionMode || null,
        dryRun: engine.dryRun ?? null,
        wireguardHealthy: engine.wireguardHealthy ?? null,
        peerCountCurrent: engine.peerCountCurrent ?? null,
        peerEnabledCount: engine.peerEnabledCount ?? null,
        observedAt: engine.observedAt || null,
      },
    } : null,
    usa: usa ? { id: usa.id, code: usa.code, lastHeartbeat: usa.last_heartbeat_at || usa.lastHeartbeatAt || null } : null,
    settings: {
      defaultNodeCode: settings.body.default_node_code,
      provisioningEnabled: settings.body.provisioning_enabled,
      automaticNodeAssignment: settings.body.automatic_node_assignment,
    },
  }, null, 2));
})().catch(err => {
  console.error('TOKYO-01 STATUS FAILED:', err?.message || String(err));
  process.exit(1);
});
